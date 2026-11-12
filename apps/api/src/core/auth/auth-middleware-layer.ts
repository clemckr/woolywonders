import { Authentication, CurrentUser, Unauthorized, UserId } from "@woolywonders/core";
import { Effect, Layer, Option } from "effect";
import { HttpServerRequest } from "effect/http";

import { AuthService } from "#/core/auth/auth-service.ts";

export const AuthenticationLayerNoDeps = Layer.effect(
  Authentication,
  Effect.gen(function* () {
    const auth = yield* AuthService;

    return Authentication.of(
      Effect.fn("Authentication")(function* (httpEffect) {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const session = yield* auth.getSession(request.headers);
        if (Option.isNone(session)) {
          return yield* new Unauthorized({ message: "Missing or expired session" });
        }
        const { user } = session.value;
        yield* Effect.annotateCurrentSpan({ "user.id": user.id });
        return yield* Effect.provideService(httpEffect, CurrentUser, {
          id: UserId.make(user.id),
          email: user.email,
          name: user.name,
        }).pipe(Effect.annotateLogs({ userId: user.id }));
      }),
    );
  }),
);

export const AuthenticationLayer = AuthenticationLayerNoDeps.pipe(Layer.provide(AuthService.layer));
