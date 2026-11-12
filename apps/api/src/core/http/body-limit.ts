import { ByteSize, Effect, Layer } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import { AUTH_BASE_PATH } from "#/core/auth/auth-service.ts";

const MAX_BODY_SIZE = ByteSize.megabytes(1);

// Caps every body read through Effect: JSON, text and multipart (whose total
// size defaults to it, see `asMultipart({ maxTotalSize })` to raise it).
export const MaxBodySizeLayer = Layer.succeed(HttpServerRequest.MaxBodySize)(MAX_BODY_SIZE);

// better-auth reads the raw body stream, which `MaxBodySize` does not cap, so
// its requests are checked against their declared length instead. Chunked
// bodies have none, and browsers never send them to better-auth.
export const AuthBodyLimitMiddleware = HttpRouter.middleware(
  // Wrapped in an Effect: passed bare, `Effect.fn` defeats the inference of
  // `HttpRouter.middleware`'s function overload.
  Effect.succeed(
    Effect.fn("AuthBodyLimitMiddleware")(function* (httpEffect) {
      const request = yield* HttpServerRequest.HttpServerRequest;
      if (
        request.url.startsWith(`${AUTH_BASE_PATH}/`) &&
        (request.headers["transfer-encoding"] !== undefined ||
          Number(request.headers["content-length"]) > Number(MAX_BODY_SIZE))
      ) {
        return HttpServerResponse.empty({ status: 413 });
      }
      return yield* httpEffect;
    }),
  ),
  { global: true },
);
