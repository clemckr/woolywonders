import type { Colorway } from "@woolywonders/core";

import { Api, CurrentUser } from "@woolywonders/core";
import { Effect, Layer, Option, Struct } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { AuthenticationLayer } from "#/core/auth/auth-middleware-layer.ts";
import { makeUploadRateLimit, RateLimiterLayer } from "#/core/http/rate-limit.ts";
import { Storage } from "#/core/storage/storage-service.ts";
import { ColorwayService } from "#/features/directory/colorway-service.ts";
import { photoIdOf, thumbnailKey } from "#/features/directory/photo-store.ts";

// Storage keys to public URLs, also for the colorway of a skein or a wish.
export const colorwayToJson = (colorway: Colorway, url: (key: string) => string) =>
  Struct.evolve(colorway, {
    coverPhoto: Option.map(url),
    photos: (keys) => keys.map((key) => ({ id: photoIdOf(key), url: url(key) })),
  });

export const ColorwayHttpHandlersNoDeps = HttpApiBuilder.group(
  Api,
  "colorways",
  Effect.fn(function* (handlers) {
    const colorways = yield* ColorwayService;
    const storage = yield* Storage;
    const uploadRateLimit = yield* makeUploadRateLimit;

    const toJson = (colorway: Colorway, url = (key: string) => storage.url(key)) =>
      colorwayToJson(colorway, url);
    const thumbnailUrl = (key: string) => storage.url(thumbnailKey(key));

    return handlers.handleAll({
      list: Effect.fn(function* ({ query: { yarnId, ...params } }) {
        const user = yield* CurrentUser;
        const page = yield* colorways.list(user.id, yarnId, params);
        return {
          ...page,
          items: page.items.map(({ colorway, skeinCount }) =>
            Object.assign(toJson(colorway, thumbnailUrl), { skeinCount }),
          ),
        };
      }),
      getById: Effect.fn(function* ({ params }) {
        const user = yield* CurrentUser;
        return toJson(yield* colorways.findById(user.id, params.id));
      }),
      create: Effect.fn(function* ({ payload }) {
        const user = yield* CurrentUser;
        return toJson(yield* colorways.create(user.id, payload));
      }),
      update: Effect.fn(function* ({ params, payload }) {
        const user = yield* CurrentUser;
        return toJson(yield* colorways.update(user.id, params.id, payload));
      }),
      remove: Effect.fn(function* ({ params }) {
        const user = yield* CurrentUser;
        yield* colorways.remove(user.id, params.id);
      }),
      setCoverPhoto: Effect.fn(function* ({ params, payload }) {
        const user = yield* CurrentUser;
        return toJson(yield* colorways.setCoverPhoto(user.id, params.id, payload.file.path));
      }, uploadRateLimit),
      removeCoverPhoto: Effect.fn(function* ({ params }) {
        const user = yield* CurrentUser;
        return toJson(yield* colorways.removeCoverPhoto(user.id, params.id));
      }),
      addPhoto: Effect.fn(function* ({ params, payload }) {
        const user = yield* CurrentUser;
        return toJson(yield* colorways.addPhoto(user.id, params.id, payload.file.path));
      }, uploadRateLimit),
      removePhoto: Effect.fn(function* ({ params }) {
        const user = yield* CurrentUser;
        return toJson(yield* colorways.removePhoto(user.id, params.id, params.photoId));
      }),
      setPhotoOrder: Effect.fn(function* ({ params, payload }) {
        const user = yield* CurrentUser;
        return toJson(yield* colorways.setPhotoOrder(user.id, params.id, payload.photos));
      }),
    });
  }),
);

export const ColorwayHttpHandlers = ColorwayHttpHandlersNoDeps.pipe(
  Layer.provide([ColorwayService.layer, AuthenticationLayer, RateLimiterLayer]),
);
