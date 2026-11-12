import { CurrentUser, TooManyRequests } from "@woolywonders/core";
import { Duration, Effect, Layer, Option } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { RateLimiter } from "effect/persistence";

// ponytail: in-memory store, so limits are per instance and stale keys are
// never evicted. Switch to `RateLimiter.layerStoreRedis` when running more than
// one instance.
export const RateLimiterLayer = RateLimiter.layer.pipe(Layer.provide(RateLimiter.layerStoreMemory));

// Answers whether `key` may go ahead, or how long until it may.
const consume = (
  limiter: RateLimiter.RateLimiter,
  options: { readonly key: string; readonly limit: number; readonly window: Duration.Input },
) =>
  limiter.consume(options).pipe(
    Effect.as(Option.none<number>()),
    Effect.catchReason("RateLimiterError", "RateLimitExceeded", ({ retryAfter }) =>
      Effect.succeedSome(Math.ceil(Duration.toSeconds(retryAfter))),
    ),
    // The in-memory store cannot fail.
    Effect.orDie,
  );

// In production the API sits behind Caddy, so the socket address is Caddy's.
// Caddy replaces any client-sent `x-forwarded-for` with the address it saw
// (unless `trusted_proxies` is set), and the rightmost entry is always the one
// added by the closest proxy. The header is only trustworthy if the API port is
// reachable through Caddy alone; without it (local dev) the socket address is used.
const clientAddress = (request: HttpServerRequest.HttpServerRequest) =>
  request.headers["x-forwarded-for"]?.split(",").at(-1)?.trim() ||
  Option.getOrElse(request.remoteAddress, () => "unknown");

export const IpRateLimitMiddleware = HttpRouter.middleware(
  Effect.gen(function* () {
    const limiter = yield* RateLimiter.RateLimiter;
    return Effect.fn("IpRateLimitMiddleware")(function* (httpEffect) {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const retryAfter = yield* consume(limiter, {
        key: `ip:${clientAddress(request)}`,
        limit: 300,
        window: "1 minute",
      });
      if (Option.isSome(retryAfter)) {
        return HttpServerResponse.empty({
          status: 429,
          headers: { "retry-after": String(retryAfter.value) },
        });
      }
      return yield* httpEffect;
    });
  }),
  { global: true },
).pipe(Layer.provide(RateLimiterLayer));

// Caps object storage uploads per signed-in user. The multipart body has
// already been received by then, this only spares processing and storage.
export const makeUploadRateLimit = Effect.gen(function* () {
  const limiter = yield* RateLimiter.RateLimiter;
  return Effect.fn("UploadRateLimit")(function* <A, E, R>(effect: Effect.Effect<A, E, R>) {
    const user = yield* CurrentUser;
    const retryAfter = yield* consume(limiter, {
      key: `upload:${user.id}`,
      limit: 20,
      window: "10 minutes",
    });
    if (Option.isSome(retryAfter)) {
      return yield* new TooManyRequests({ retryAfterSeconds: retryAfter.value });
    }
    return yield* effect;
  });
});
