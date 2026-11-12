import { Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";

import { AUTH_BASE_PATH, AuthService } from "#/core/auth/auth-service.ts";

// better-auth owns everything under its base path.
export const AuthRoutes = HttpRouter.use(
  Effect.fn(function* (router) {
    const auth = yield* AuthService;
    yield* router.add("*", `${AUTH_BASE_PATH}/*`, auth.handler);
  }),
).pipe(Layer.provide(AuthService.layer));
