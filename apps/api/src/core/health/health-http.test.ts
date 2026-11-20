import { NodeHttpServer } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { HealthApiGroup } from "@woolywonders/core";
import { ConfigProvider, Effect, Layer } from "effect";
import { HttpClient, HttpRouter } from "effect/http";
import { HttpApi, HttpApiBuilder } from "effect/http-api";
import { SqlClient } from "effect/sql";

import { HealthAuthenticationLayer, HealthHttpHandlersNoDeps } from "#/core/health/health-http.ts";
import { Storage, StorageError } from "#/core/storage/storage-service.ts";

// Only the health group, so the other groups' dependencies are not needed.
const HealthOnlyApi = HttpApi.make("woolywonders").add(HealthApiGroup);

let storageUp = true;
const TestStorageLayer = Layer.succeed(
  Storage,
  Storage.of({
    put: () => Effect.void,
    get: () => Effect.succeed(new Uint8Array()),
    delete: () => Effect.void,
    deletePrefix: () => Effect.void,
    url: (key) => key,
    check: Effect.suspend(() =>
      storageUp ? Effect.void : Effect.fail(new StorageError({ message: "down" })),
    ),
  }),
);

// The handler only runs sql`SELECT 1`, which resolves to rows.
const TestSqlLayer = Layer.succeed(
  SqlClient.SqlClient,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  (() => Effect.succeed([])) as unknown as SqlClient.SqlClient,
);

const TestServerLayer = HttpRouter.serve(HttpApiBuilder.layer(HealthOnlyApi), {
  disableListenLog: true,
  disableLogger: true,
}).pipe(
  Layer.provide(HealthHttpHandlersNoDeps),
  Layer.provide([TestStorageLayer, TestSqlLayer, HealthAuthenticationLayer]),
  Layer.provideMerge(NodeHttpServer.layerTest),
  Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({ HEALTH_TOKEN: "secret" }))),
);

const ready = (token?: string) =>
  HttpClient.get("/api/health/ready", {
    headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
  });

layer(TestServerLayer)("Health HTTP API", (it) => {
  it.effect("answers the liveness check without a token", () =>
    Effect.gen(function* () {
      const response = yield* HttpClient.get("/api/health/check");
      assert.strictEqual(response.status, 200);
      assert.deepStrictEqual(yield* response.json, { status: "ok" });
    }),
  );

  it.effect("rejects the readiness check without the right token", () =>
    Effect.gen(function* () {
      assert.strictEqual((yield* ready()).status, 401);
      assert.strictEqual((yield* ready("wrong")).status, 401);
    }),
  );

  it.effect("answers the readiness check when dependencies are up", () =>
    Effect.gen(function* () {
      storageUp = true;
      const response = yield* ready("secret");
      assert.strictEqual(response.status, 200);
      assert.deepStrictEqual(yield* response.json, { status: "ok" });
    }),
  );

  it.effect("names the failed dependency without its details", () =>
    Effect.gen(function* () {
      storageUp = false;
      const response = yield* ready("secret");
      assert.strictEqual(response.status, 503);
      assert.deepStrictEqual(yield* response.json, {
        _tag: "ServiceUnavailable",
        failed: ["storage"],
      });
    }),
  );
});
