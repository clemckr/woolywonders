import { Schema, SchemaTransformation } from "effect";
import { Model } from "effect/schema";

import { CoverPhoto, PhotoId } from "#/shared/photo.ts";
import { Notes, ShortText } from "#/shared/text.ts";

import { YarnId } from "./yarn-model.ts";

export const ColorwayId = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("ColorwayId"));
export type ColorwayId = typeof ColorwayId.Type;

// Neutrals, then around the color wheel; the `color_family` enum has the
// same values in the same order.
export const ColorFamily = Schema.Literals([
  "white",
  "gray",
  "black",
  "brown",
  "red",
  "pink",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "multicolor",
]);

// A `#rrggbb` code, accepted in any case, stored and returned lowercase.
export const ExactColor = Schema.String.check(Schema.isPattern(/^#[0-9a-f]{6}$/i)).pipe(
  Schema.decode(SchemaTransformation.toLowerCase()),
);

// A directory or catalog colorway as the rows of a list show it.
export const ColorChip = Schema.Struct({
  colorFamily: ColorFamily,
  exactColor: Schema.OptionFromNullOr(ExactColor),
});
export type ColorChip = typeof ColorChip.Type;

export const MAX_COLORWAY_PHOTOS = 3;

export const MAX_COLORWAYS_PER_YARN = 100;

// Storage keys in the database, public URLs in JSON, like `CoverPhoto`, and
// addressed by their id in the photo endpoints.
const Photos = Schema.Array(Schema.String).check(Schema.isMaxLength(MAX_COLORWAY_PHOTOS));
const JsonPhotos = Schema.Array(Schema.Struct({ id: PhotoId, url: Schema.String }));

// Shared with `CatalogColorway`, see ADR 0001.
export const ColorwayFields = {
  name: ShortText,
  colorFamily: ColorFamily,
  exactColor: Model.FieldOption(ExactColor),
  coverPhoto: CoverPhoto,
  photos: Model.Field({ select: Photos, insert: Schema.fromJsonString(Photos), json: JsonPhotos }),
  notes: Model.FieldOption(Notes),
};

// Owned through its yarn.
export class Colorway extends Model.Class<Colorway>("Colorway")({
  id: Model.UuidV7Insert(ColorwayId),
  // Cannot change after creation.
  yarnId: YarnId.pipe(Model.FieldExcept(["update", "jsonUpdate"])),
  ...ColorwayFields,
  // Set when the cover photo or photos shown are the linked catalog
  // colorway's, the colorway having none of its own. Computed on read, never
  // written.
  coverPhotoFromCatalog: Model.FieldOnly(["select", "json"])(Schema.Boolean),
  photosFromCatalog: Model.FieldOnly(["select", "json"])(Schema.Boolean),
  createdAt: Model.DateTimeInsertFromDate,
  updatedAt: Model.DateTimeUpdateFromDate,
}) {}

export class ColorwayNotFound extends Schema.TaggedError<ColorwayNotFound>()(
  "ColorwayNotFound",
  { id: ColorwayId },
  { httpApiStatus: 404 },
) {}

export class ColorwayLimitReached extends Schema.TaggedError<ColorwayLimitReached>()(
  "ColorwayLimitReached",
  { limit: Schema.Int },
  { httpApiStatus: 409 },
) {}

export class ColorwayPhotoLimitReached extends Schema.TaggedError<ColorwayPhotoLimitReached>()(
  "ColorwayPhotoLimitReached",
  { id: ColorwayId },
  { httpApiStatus: 409 },
) {}
