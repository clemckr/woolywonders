import { NodeHttpServer } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { HttpClient, HttpRouter, HttpServerResponse } from "effect/http";

import { IpRateLimitMiddleware } from "#/core/http/rate-limit.ts";

const TestServerLayer = HttpRouter.serve(
  Layer.mergeAll(HttpRouter.add("GET", "/", HttpServerResponse.empty()), IpRateLimitMiddleware),
  { disableListenLog: true, disableLogger: true },
).pipe(Layer.provideMerge(NodeHttpServer.layerTest));

layer(TestServerLayer)("IpRateLimitMiddleware", (it) => {
  it.effect("answers 429 once an address has used up its budget", () =>
    Effect.gen(function* () {
      const http = yield* HttpClient.HttpClient;
      for (let i = 0; i < 300; i++) {
        assert.strictEqual((yield* http.get("/")).status, 204);
      }
      const response = yield* http.get("/");
      assert.strictEqual(response.status, 429);
      assert.strictEqual(response.headers["retry-after"], "60");
    }),
  );

  it.effect("keys by the address the closest proxy forwarded", () =>
    Effect.gen(function* () {
      const http = yield* HttpClient.HttpClient;
      const from = (forwardedFor: string) =>
        http.get("/", { headers: { "x-forwarded-for": forwardedFor } });
      for (let i = 0; i < 300; i++) {
        yield* from("spoofed, 203.0.113.1");
      }
      assert.strictEqual((yield* from("203.0.113.1")).status, 429);
      assert.strictEqual((yield* from("spoofed, 203.0.113.2")).status, 204);
    }),
  );
});
