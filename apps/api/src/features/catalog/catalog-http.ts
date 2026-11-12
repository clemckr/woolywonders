import { Api, CurrentUser } from "@woolywonders/core";
import { Effect, Layer, Option, Struct } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { AuthenticationLayer } from "#/core/auth/auth-middleware-layer.ts";
import { Storage } from "#/core/storage/storage-service.ts";
import { CatalogService } from "#/features/catalog/catalog-service.ts";
import { photoIdOf, thumbnailKey } from "#/features/directory/photo-store.ts";

export const CatalogHttpHandlersNoDeps = HttpApiBuilder.group(
  Api,
  "catalog",
  Effect.fn(function* (handlers) {
    const catalog = yield* CatalogService;
    const storage = yield* Storage;

    const thumbnailUrl = (key: string) => storage.url(thumbnailKey(key));

    return handlers.handleAll({
      listCatalogs: ({ query }) => catalog.listCatalogs(query),
      listYarns: Effect.fn(function* ({ query: { catalogId, ...params } }) {
        const user = yield* CurrentUser;
        const page = yield* catalog.listYarns(user.id, catalogId, params);
        return {
          ...page,
          items: page.items.map(
            Struct.evolve({ yarn: Struct.evolve({ coverPhoto: Option.map(thumbnailUrl) }) }),
          ),
        };
      }),
      listColorways: Effect.fn(function* ({ params }) {
        const user = yield* CurrentUser;
        const colorways = yield* catalog.listColorways(user.id, params.id);
        return colorways.map(
          Struct.evolve({
            colorway: Struct.evolve({
              coverPhoto: Option.map(thumbnailUrl),
              photos: (keys) => keys.map((key) => ({ id: photoIdOf(key), url: thumbnailUrl(key) })),
            }),
          }),
        );
      }),
      // An earlier import may have a cover photo of its own by now, or show
      // the catalog yarn's.
      importYarn: Effect.fn(function* ({ params, payload }) {
        const user = yield* CurrentUser;
        const yarn = yield* catalog.importYarn(user.id, params.id, payload.colorwayIds);
        return Struct.evolve(yarn, { coverPhoto: Option.map((key) => storage.url(key)) });
      }),
    });
  }),
);

export const CatalogHttpHandlers = CatalogHttpHandlersNoDeps.pipe(
  Layer.provide([CatalogService.layer, AuthenticationLayer]),
);
