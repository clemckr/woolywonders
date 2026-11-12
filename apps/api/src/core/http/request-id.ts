import { Effect } from "effect";
import { HttpEffect, HttpMiddleware, HttpServerRequest, HttpServerResponse } from "effect/http";

// The incoming id is untrusted and ends up in logs and a response header.
const SAFE_REQUEST_ID = /^[\w.:-]{1,64}$/;

// Server level middleware (`HttpRouter.serve({ middleware })`) rather than a
// router one, so it also wraps the request log line: it runs
// `HttpMiddleware.logger` itself, serve with `disableLogger: true`. The header
// goes through a pre-response handler so error responses carry it too.
export const RequestIdMiddleware = HttpMiddleware.make((httpApp) =>
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const incoming = request.headers["x-request-id"];
    const requestId =
      incoming !== undefined && SAFE_REQUEST_ID.test(incoming) ? incoming : crypto.randomUUID();
    yield* Effect.annotateCurrentSpan({ "request.id": requestId });
    yield* HttpEffect.appendPreResponseHandler((_, response) =>
      Effect.succeed(HttpServerResponse.setHeader(response, "x-request-id", requestId)),
    );
    return yield* Effect.annotateLogs(HttpMiddleware.logger(httpApp), { requestId });
  }),
);
