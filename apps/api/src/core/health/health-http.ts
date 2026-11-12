import { Api, HealthAuthentication, ServiceUnavailable, Unauthorized } from "@woolywonders/core";
import { Array, Config, Effect, Layer, Option, Redacted } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { SqlClient } from "effect/sql";
import { createHash, timingSafeEqual } from "node:crypto";

import { requiredInProduction } from "#/core/config/production-config.ts";
import { DatabaseLayer } from "#/core/database/database-layer.ts";
import { Storage } from "#/core/storage/storage-service.ts";

const CHECK_TIMEOUT = "2 seconds";

// Hashing gives both sides the same length, as `timingSafeEqual` requires.
const sha256 = (value: string) => createHash("sha256").update(value).digest();

// The cause is only logged: the response names the dependency, nothing more.
const failedCheck = <E>(name: "database" | "storage", check: Effect.Effect<unknown, E>) =>
  check.pipe(
    Effect.timeout(CHECK_TIMEOUT),
    Effect.as(Option.none<typeof name>()),
    Effect.catchCause((cause) =>
      Effect.logWarning(`Readiness check failed: ${name}`, cause).pipe(
        Effect.as(Option.some(name)),
      ),
    ),
  );

export const HealthAuthenticationLayer = Layer.effect(
  HealthAuthentication,
  Effect.gen(function* () {
    const token = yield* requiredInProduction(Config.Redacted("HEALTH_TOKEN"));

    // Production refuses to start without a token instead.
    if (Option.isNone(token)) {
      yield* Effect.logWarning("HEALTH_TOKEN is not set, /api/health/ready is unauthenticated");
      return HealthAuthentication.of({ bearer: (httpEffect) => httpEffect });
    }

    const expected = sha256(Redacted.value(token.value));
    return HealthAuthentication.of({
      bearer: Effect.fn("HealthAuthentication")(function* (httpEffect, { credential }) {
        if (!timingSafeEqual(sha256(Redacted.value(credential)), expected)) {
          return yield* new Unauthorized({ message: "Missing or invalid bearer token" });
        }
        return yield* httpEffect;
      }),
    });
  }),
);

export const HealthHttpHandlersNoDeps = HttpApiBuilder.group(
  Api,
  "health",
  Effect.fn(function* (handlers) {
    const sql = yield* SqlClient.SqlClient;
    const storage = yield* Storage;

    return handlers
      .handle("check", () => Effect.succeed({ status: "ok" as const }))
      .handle(
        "ready",
        Effect.fn(function* () {
          const failed = Array.getSomes(
            yield* Effect.all(
              [failedCheck("database", sql`SELECT 1`), failedCheck("storage", storage.check)],
              { concurrency: "unbounded" },
            ),
          );
          if (failed.length > 0) return yield* new ServiceUnavailable({ failed });
          return { status: "ok" as const };
        }),
      );
  }),
);

export const HealthHttpHandlers = HealthHttpHandlersNoDeps.pipe(
  Layer.provide([DatabaseLayer, HealthAuthenticationLayer]),
);
