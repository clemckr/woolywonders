import { Schema } from "effect";
import { Model } from "effect/schema";

import { UserId } from "#/core/auth/index.ts";
import { CoverPhoto } from "#/shared/photo.ts";
import { Notes, ShortText } from "#/shared/text.ts";

import { BrandId } from "./brand-model.ts";

export const YarnId = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("YarnId"));
export type YarnId = typeof YarnId.Type;

export const Fiber = Schema.Literals([
  "wool",
  "merino",
  "alpaca",
  "mohair",
  "cashmere",
  "angora",
  "yak",
  "camel",
  "silk",
  "cotton",
  "linen",
  "hemp",
  "bamboo",
  "viscose",
  "acrylic",
  "nylon",
  "polyester",
  "metallic",
  "other",
]);

export const Composition = Schema.NonEmptyArray(
  Schema.Struct({
    fiber: Fiber,
    percentage: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 })),
  }),
).check(
  Schema.makeFilter(
    (fibers) =>
      new Set(fibers.map(({ fiber }) => fiber)).size === fibers.length ||
      "each fiber must appear once",
  ),
  Schema.makeFilter(
    (fibers) =>
      fibers.reduce((total, { percentage }) => total + percentage, 0) === 100 ||
      "fiber percentages must add up to 100",
  ),
);

// Crochet hooks, from 0.6 mm steel hooks to jumbo hooks. The 0.05 mm step
// covers metric, US, UK and Japanese sizes.
export const HookSizeMm = Schema.Finite.check(
  Schema.isBetween({ minimum: 0.5, maximum: 40 }),
  Schema.isMultipleOf(0.05),
);

// The Craft Yarn Council's Standard Yarn Weight System, 0 to 7.
export const YarnWeight = Schema.Literals([
  "lace",
  "superFine",
  "fine",
  "light",
  "medium",
  "bulky",
  "superBulky",
  "jumbo",
]);

export const MAX_YARNS_PER_USER = 1000;

// Decimal, for mini skeins (12.5 g) and lengths converted from yards.
const PositiveNumber = Schema.Finite.check(Schema.isGreaterThan(0));

// Shared with `CatalogYarn`, see ADR 0001.
export const YarnFields = {
  name: ShortText,
  hookSizeMm: HookSizeMm,
  weight: YarnWeight,
  weightGrams: Model.FieldOption(PositiveNumber),
  lengthMeters: Model.FieldOption(PositiveNumber),
  // jsonb columns are written as JSON strings, since the driver cannot bind
  // objects or empty arrays, and read back already parsed.
  composition: Model.FieldOption(
    Model.Field({
      select: Composition,
      insert: Schema.fromJsonString(Composition),
      update: Schema.fromJsonString(Composition),
      json: Composition,
      jsonCreate: Composition,
      jsonUpdate: Composition,
    }),
  ),
  coverPhoto: CoverPhoto,
  notes: Model.FieldOption(Notes),
};

export class Yarn extends Model.Class<Yarn>("Yarn")({
  id: Model.UuidV7Insert(YarnId),
  // The owner is taken from the session, never from the payload, and cannot
  // change after creation.
  userId: UserId.pipe(Model.FieldExcept(["update", "jsonCreate", "jsonUpdate"])),
  // One of the owner's brands, which the database enforces.
  brandId: BrandId,
  ...YarnFields,
  // Set when the cover photo shown is the linked catalog yarn's, the yarn
  // having none of its own. Computed on read, never written.
  coverPhotoFromCatalog: Model.FieldOnly(["select", "json"])(Schema.Boolean),
  createdAt: Model.DateTimeInsertFromDate,
  updatedAt: Model.DateTimeUpdateFromDate,
}) {}

export class YarnNotFound extends Schema.TaggedError<YarnNotFound>()(
  "YarnNotFound",
  { id: YarnId },
  { httpApiStatus: 404 },
) {}

export class YarnLimitReached extends Schema.TaggedError<YarnLimitReached>()(
  "YarnLimitReached",
  { limit: Schema.Int },
  { httpApiStatus: 409 },
) {}
