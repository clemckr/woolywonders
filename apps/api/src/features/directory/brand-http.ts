import { Api, CurrentUser } from "@woolywonders/core";
import { Effect, Layer } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { AuthenticationLayer } from "#/core/auth/auth-middleware-layer.ts";
import { BrandService } from "#/features/directory/brand-service.ts";

export const BrandHttpHandlersNoDeps = HttpApiBuilder.group(
  Api,
  "brands",
  Effect.fn(function* (handlers) {
    const brands = yield* BrandService;

    return handlers.handleAll({
      list: Effect.fn(function* ({ query }) {
        const user = yield* CurrentUser;
        return yield* brands.list(user.id, query);
      }),
      getById: Effect.fn(function* ({ params }) {
        const user = yield* CurrentUser;
        return yield* brands.findById(user.id, params.id);
      }),
      create: Effect.fn(function* ({ payload }) {
        const user = yield* CurrentUser;
        return yield* brands.create(user.id, payload);
      }),
      update: Effect.fn(function* ({ params, payload }) {
        const user = yield* CurrentUser;
        return yield* brands.update(user.id, params.id, payload);
      }),
      remove: Effect.fn(function* ({ params }) {
        const user = yield* CurrentUser;
        yield* brands.remove(user.id, params.id);
      }),
    });
  }),
);

export const BrandHttpHandlers = BrandHttpHandlersNoDeps.pipe(
  Layer.provide([BrandService.layer, AuthenticationLayer]),
);
