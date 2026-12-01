import type { Skein } from "@woolywonders/core";

import { Api, CurrentUser } from "@woolywonders/core";
import { Effect, Layer, Struct } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { AuthenticationLayer } from "#/core/auth/auth-middleware-layer.ts";
import { Storage } from "#/core/storage/storage-service.ts";
import { colorwayToJson } from "#/features/directory/colorway-http.ts";
import { thumbnailKey } from "#/features/directory/photo-store.ts";
import { SkeinService } from "#/features/stash/skein-service.ts";

export const SkeinHttpHandlersNoDeps = HttpApiBuilder.group(
  Api,
  "skeins",
  Effect.fn(function* (handlers) {
    const skeins = yield* SkeinService;
    const storage = yield* Storage;

    const toJson = (skein: Skein, url = (key: string) => storage.url(key)) =>
      Struct.evolve(skein, { colorway: (colorway) => colorwayToJson(colorway, url) });
    const thumbnailUrl = (key: string) => storage.url(thumbnailKey(key));

    return handlers.handleAll({
      list: Effect.fn(function* ({ query }) {
        const user = yield* CurrentUser;
        const page = yield* skeins.list(user.id, query);
        return { ...page, items: page.items.map((skein) => toJson(skein, thumbnailUrl)) };
      }),
      getById: Effect.fn(function* ({ params }) {
        const user = yield* CurrentUser;
        return toJson(yield* skeins.findById(user.id, params.id));
      }),
      create: Effect.fn(function* ({ payload }) {
        const user = yield* CurrentUser;
        return toJson(yield* skeins.create(user.id, payload));
      }),
      createMany: Effect.fn(function* ({ payload }) {
        const user = yield* CurrentUser;
        return (yield* skeins.createMany(user.id, payload)).map((skein) => toJson(skein));
      }),
      update: Effect.fn(function* ({ params, payload }) {
        const user = yield* CurrentUser;
        return toJson(yield* skeins.update(user.id, params.id, payload));
      }),
      remove: Effect.fn(function* ({ params }) {
        const user = yield* CurrentUser;
        yield* skeins.remove(user.id, params.id);
      }),
    });
  }),
);

export const SkeinHttpHandlers = SkeinHttpHandlersNoDeps.pipe(
  Layer.provide([SkeinService.layer, AuthenticationLayer]),
);
