import { Schema } from "effect";
import { Model } from "effect/schema";

import { BrandFields } from "#/features/directory/brand-model.ts";
import { ColorwayFields, MAX_COLORWAYS_PER_YARN } from "#/features/directory/colorway-model.ts";
import { YarnFields } from "#/features/directory/yarn-model.ts";

export const CatalogId = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("CatalogId"));
export type CatalogId = typeof CatalogId.Type;

export const CatalogYarnId = Schema.String.check(Schema.isUUID()).pipe(
  Schema.brand("CatalogYarnId"),
);
export type CatalogYarnId = typeof CatalogYarnId.Type;

export const CatalogColorwayId = Schema.String.check(Schema.isUUID()).pipe(
  Schema.brand("CatalogColorwayId"),
);
export type CatalogColorwayId = typeof CatalogColorwayId.Type;

// The catalog is shared and read-only.
// Its rows have the properties of a user's brands, yarns and colorways,
// photos included, see ADR 0001.
export class Catalog extends Model.Class<Catalog>("Catalog")({
  id: CatalogId,
  ...BrandFields,
}) {}

export class CatalogYarn extends Model.Class<CatalogYarn>("CatalogYarn")({
  id: CatalogYarnId,
  catalogId: CatalogId,
  ...YarnFields,
}) {}

export class CatalogColorway extends Model.Class<CatalogColorway>("CatalogColorway")({
  id: CatalogColorwayId,
  yarnId: CatalogYarnId,
  ...ColorwayFields,
}) {}

export const CatalogImport = Schema.Struct({
  colorwayIds: Schema.NonEmptyArray(CatalogColorwayId).check(
    Schema.isMaxLength(MAX_COLORWAYS_PER_YARN),
  ),
});

export class CatalogYarnNotFound extends Schema.TaggedError<CatalogYarnNotFound>()(
  "CatalogYarnNotFound",
  { id: CatalogYarnId },
  { httpApiStatus: 404 },
) {}
