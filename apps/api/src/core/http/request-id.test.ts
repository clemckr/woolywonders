import { NodeHttpServer } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Effect, Layer, Logger, References } from "effect";
import { HttpClient, HttpRouter, HttpServerResponse } from "effect/http";

import { RequestIdMiddleware } from "#/core/http/request-id.ts";

const logs: Array<{ readonly message: unknown; readonly requestId: unknown }> = [];
const TestLogger = Logger.layer([
  Logger.make(({ message, fiber }) => {
    logs.push({ message, requestId: fiber.getRef(References.CurrentLogAnnotations)["requestId"] });
  }),
]);

const TestServerLayer = HttpRouter.serve(
  HttpRouter.add("GET", "/", Effect.log("handler").pipe(Effect.as(HttpServerResponse.empty()))),
  { disableListenLog: true, disableLogger: true, middleware: RequestIdMiddleware },
).pipe(Layer.provideMerge(NodeHttpServer.layerTest), Layer.provide(TestLogger));

layer(TestServerLayer)("RequestIdMiddleware", (it) => {
  it.effect("annotates handler and request logs, and echoes the id", () =>
    Effect.gen(function* () {
      logs.length = 0;
      const response = yield* HttpClient.get("/", { headers: { "x-request-id": "abc-123" } });
      assert.strictEqual(response.headers["x-request-id"], "abc-123");
      assert.deepStrictEqual(logs, [
        { message: ["handler"], requestId: "abc-123" },
        { message: ["Sent HTTP response"], requestId: "abc-123" },
      ]);
    }),
  );

  it.effect("replaces an unsafe incoming id", () =>
    Effect.gen(function* () {
      const response = yield* HttpClient.get("/", { headers: { "x-request-id": 'a" b={}' } });
      assert.match(response.headers["x-request-id"] ?? "", /^[0-9a-f-]{36}$/);
    }),
  );
});
