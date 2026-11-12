import type { CatalogColorwayId, CatalogId, CatalogYarnId } from "@woolywonders/core";

import { MAX_PAGE_LIMIT } from "@woolywonders/core";
import { Context, Effect, Layer } from "effect";

import { ApiClient } from "#/lib/api-client.ts";

// ponytail: only the first page of catalogs and of a catalog's yarns; page
// through once they outgrow MAX_PAGE_LIMIT.
const firstPage = { limit: MAX_PAGE_LIMIT, offset: 0 };

// The shared catalogs through the `/api/catalogs` and `/api/catalog-yarns`
// endpoints. Import failures keep their API error's tag, e.g. `YarnLimitReached`.
export class CatalogService extends Context.Service<CatalogService>()(
  "woolywonders/web/features/catalog/CatalogService",
  {
    make: Effect.gen(function* () {
      const api = yield* ApiClient;

      const listCatalogs = api.catalog.listCatalogs({ query: firstPage });
      const listYarns = (catalogId: CatalogId) =>
        api.catalog.listYarns({ query: { catalogId, ...firstPage } });
      const listColorways = (id: CatalogYarnId) => api.catalog.listColorways({ params: { id } });

      // Imports the yarn and the given colorways into the user's directory;
      // returns the imported yarn.
      const importYarn = (input: {
        yarnId: CatalogYarnId;
        colorwayIds: readonly [CatalogColorwayId, ...Array<CatalogColorwayId>];
      }) =>
        api.catalog.importYarn({
          params: { id: input.yarnId },
          payload: { colorwayIds: input.colorwayIds },
        });

      return { listCatalogs, listYarns, listColorways, importYarn };
    }),
  },
) {
  static readonly layer = Layer.effect(CatalogService, CatalogService.make).pipe(
    Layer.provide(ApiClient.layer),
  );
}
