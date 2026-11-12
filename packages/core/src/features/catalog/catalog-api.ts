import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api";

import { Authentication } from "#/core/auth/index.ts";
import { BrandLimitReached } from "#/features/directory/brand-model.ts";
import { ColorChip, ColorwayLimitReached } from "#/features/directory/colorway-model.ts";
import { Yarn, YarnId, YarnLimitReached } from "#/features/directory/yarn-model.ts";
import { Page, PageParams } from "#/shared/pagination.ts";

import {
  Catalog,
  CatalogColorway,
  CatalogId,
  CatalogImport,
  CatalogYarn,
  CatalogYarnId,
  CatalogYarnNotFound,
} from "./catalog-model.ts";

// `colorChips` shows the first three colorways, in the order they are listed.
export const CatalogListItem = Schema.Struct({
  catalog: Catalog.json,
  yarnCount: Schema.Int,
  colorwayCount: Schema.Int,
  colorChips: Schema.Array(ColorChip),
});

// `importedYarnId` is the signed-in user's yarn imported from it, when they
// have one.
export const CatalogYarnListItem = Schema.Struct({
  yarn: CatalogYarn.json,
  colorwayCount: Schema.Int,
  colorChips: Schema.Array(ColorChip),
  importedYarnId: Schema.OptionFromNullOr(YarnId),
});

// `imported` when the signed-in user's imported yarn has it.
export const CatalogColorwayListItem = Schema.Struct({
  colorway: CatalogColorway.json,
  imported: Schema.Boolean,
});

export class CatalogApiGroup extends HttpApiGroup.make("catalog")
  .add(
    HttpApiEndpoint.get("listCatalogs", "/catalogs", {
      query: PageParams,
      success: Page(CatalogListItem),
    }).annotate(OpenApi.Description, "Ordered by name"),
    HttpApiEndpoint.get("listYarns", "/catalog-yarns", {
      query: Schema.Struct({ ...PageParams.fields, catalogId: CatalogId }),
      success: Page(CatalogYarnListItem),
    }).annotate(
      OpenApi.Description,
      "Lists the yarns of a catalog, ordered by name. Cover photo URLs point to 512px thumbnails",
    ),
    HttpApiEndpoint.get("listColorways", "/catalog-yarns/:id/colorways", {
      params: { id: CatalogYarnId },
      success: Schema.Array(CatalogColorwayListItem),
    }).annotate(
      OpenApi.Description,
      "Lists every colorway of a catalog yarn, ordered by name. Photo URLs point to 512px thumbnails",
    ),
    HttpApiEndpoint.post("importYarn", "/catalog-yarns/:id/import", {
      params: { id: CatalogYarnId },
      payload: CatalogImport,
      success: Yarn.json,
      error: [CatalogYarnNotFound, BrandLimitReached, YarnLimitReached, ColorwayLimitReached],
    }).annotate(
      OpenApi.Description,
      "Imports the yarn and the given colorways into the signed-in user's directory, " +
        "under their brand for this catalog, or of the same name in any case, created when " +
        "they have none, and into their earlier import of the yarn. Colorways already " +
        "imported, or not of this yarn, are skipped. Returns the imported yarn",
    ),
  )
  .middleware(Authentication)
  .annotateMerge(
    OpenApi.annotations({
      title: "Catalog",
      description: "Browse the shared catalogs and import yarns from them",
    }),
  ) {}
