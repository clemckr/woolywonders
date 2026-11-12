import type { Wish } from "@woolywonders/core";

import { Api, CurrentUser } from "@woolywonders/core";
import { Effect, Layer, Struct } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { AuthenticationLayer } from "#/core/auth/auth-middleware-layer.ts";
import { Storage } from "#/core/storage/storage-service.ts";
import { colorwayToJson } from "#/features/directory/colorway-http.ts";
import { thumbnailKey } from "#/features/directory/photo-store.ts";
import { WishService } from "#/features/wishlist/wish-service.ts";

export const WishHttpHandlersNoDeps = HttpApiBuilder.group(
  Api,
  "wishes",
  Effect.fn(function* (handlers) {
    const wishes = yield* WishService;
    const storage = yield* Storage;

    const toJson = (wish: Wish, url = (key: string) => storage.url(key)) =>
      Struct.evolve(wish, { colorway: (colorway) => colorwayToJson(colorway, url) });
    const thumbnailUrl = (key: string) => storage.url(thumbnailKey(key));

    return handlers.handleAll({
      list: Effect.fn(function* ({ query }) {
        const user = yield* CurrentUser;
        const page = yield* wishes.list(user.id, query);
        return { ...page, items: page.items.map((wish) => toJson(wish, thumbnailUrl)) };
      }),
      getById: Effect.fn(function* ({ params }) {
        const user = yield* CurrentUser;
        return toJson(yield* wishes.findById(user.id, params.id));
      }),
      create: Effect.fn(function* ({ payload }) {
        const user = yield* CurrentUser;
        return toJson(yield* wishes.create(user.id, payload));
      }),
      update: Effect.fn(function* ({ params, payload }) {
        const user = yield* CurrentUser;
        return toJson(yield* wishes.update(user.id, params.id, payload));
      }),
      remove: Effect.fn(function* ({ params }) {
        const user = yield* CurrentUser;
        yield* wishes.remove(user.id, params.id);
      }),
    });
  }),
);

export const WishHttpHandlers = WishHttpHandlersNoDeps.pipe(
  Layer.provide([WishService.layer, AuthenticationLayer]),
);
