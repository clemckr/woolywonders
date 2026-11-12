import type { Yarn } from "@woolywonders/core";

import { Api, CurrentUser } from "@woolywonders/core";
import { Effect, Layer, Option, Struct } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { AuthenticationLayer } from "#/core/auth/auth-middleware-layer.ts";
import { makeUploadRateLimit, RateLimiterLayer } from "#/core/http/rate-limit.ts";
import { Storage } from "#/core/storage/storage-service.ts";
import { colorwayToJson } from "#/features/directory/colorway-http.ts";
import { thumbnailKey } from "#/features/directory/photo-store.ts";
import { YarnService } from "#/features/directory/yarn-service.ts";

export const YarnHttpHandlersNoDeps = HttpApiBuilder.group(
  Api,
  "yarns",
  Effect.fn(function* (handlers) {
    const yarns = yield* YarnService;
    const storage = yield* Storage;
    const uploadRateLimit = yield* makeUploadRateLimit;

    const toJson = (yarn: Yarn, url = (key: string) => storage.url(key)) =>
      Struct.evolve(yarn, { coverPhoto: Option.map(url) });
    const thumbnailUrl = (key: string) => storage.url(thumbnailKey(key));
    const fullToJson = (saved: Effect.Success<ReturnType<typeof yarns.save>>) => ({
      yarn: toJson(saved.yarn),
      colorways: saved.colorways.map((colorway) =>
        colorwayToJson(colorway, (key) => storage.url(key)),
      ),
    });

    return handlers.handleAll({
      list: Effect.fn(function* ({ query }) {
        const user = yield* CurrentUser;
        const page = yield* yarns.list(user.id, query);
        return {
          ...page,
          items: page.items.map(Struct.evolve({ yarn: (yarn) => toJson(yarn, thumbnailUrl) })),
        };
      }),
      getById: Effect.fn(function* ({ params }) {
        const user = yield* CurrentUser;
        return toJson(yield* yarns.findById(user.id, params.id));
      }),
      create: Effect.fn(function* ({ payload }) {
        const user = yield* CurrentUser;
        return toJson(yield* yarns.create(user.id, payload));
      }),
      update: Effect.fn(function* ({ params, payload }) {
        const user = yield* CurrentUser;
        return toJson(yield* yarns.update(user.id, params.id, payload));
      }),
      createFull: Effect.fn(function* ({ payload }) {
        const user = yield* CurrentUser;
        const saved = yield* yarns
          .save(user.id, undefined, payload)
          // Only an update can miss its yarn.
          .pipe(Effect.catchTag("YarnNotFound", Effect.die));
        return fullToJson(saved);
      }),
      updateFull: Effect.fn(function* ({ params, payload }) {
        const user = yield* CurrentUser;
        const saved = yield* yarns
          .save(user.id, params.id, payload)
          // Only a create can reach the yarn limit.
          .pipe(Effect.catchTag("YarnLimitReached", Effect.die));
        return fullToJson(saved);
      }),
      remove: Effect.fn(function* ({ params }) {
        const user = yield* CurrentUser;
        yield* yarns.remove(user.id, params.id);
      }),
      setCoverPhoto: Effect.fn(function* ({ params, payload }) {
        const user = yield* CurrentUser;
        return toJson(yield* yarns.setCoverPhoto(user.id, params.id, payload.file.path));
      }, uploadRateLimit),
      removeCoverPhoto: Effect.fn(function* ({ params }) {
        const user = yield* CurrentUser;
        return toJson(yield* yarns.removeCoverPhoto(user.id, params.id));
      }),
    });
  }),
);

export const YarnHttpHandlers = YarnHttpHandlersNoDeps.pipe(
  Layer.provide([YarnService.layer, AuthenticationLayer, RateLimiterLayer]),
);
