import { Schema } from "effect";
import { Model } from "effect/schema";

import { UserId } from "#/core/auth/index.ts";
import { Notes, ShortText } from "#/shared/text.ts";

export const BrandId = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("BrandId"));
export type BrandId = typeof BrandId.Type;

export const MAX_BRANDS_PER_USER = 1000;

// Kept in the case typed. Names are unique per user regardless of case,
// which the database enforces.
export const BrandName = ShortText;

// Shared with `Catalog`, see ADR 0001.
export const BrandFields = {
  name: BrandName,
  notes: Model.FieldOption(Notes),
};

export class Brand extends Model.Class<Brand>("Brand")({
  id: Model.UuidV7Insert(BrandId),
  // The owner is taken from the session, never from the payload, and cannot
  // change after creation.
  userId: UserId.pipe(Model.FieldExcept(["update", "jsonCreate", "jsonUpdate"])),
  ...BrandFields,
  createdAt: Model.DateTimeInsertFromDate,
  updatedAt: Model.DateTimeUpdateFromDate,
}) {}

export class BrandNotFound extends Schema.TaggedError<BrandNotFound>()(
  "BrandNotFound",
  { id: BrandId },
  { httpApiStatus: 404 },
) {}

export class BrandLimitReached extends Schema.TaggedError<BrandLimitReached>()(
  "BrandLimitReached",
  { limit: Schema.Int },
  { httpApiStatus: 409 },
) {}

export class BrandNameTaken extends Schema.TaggedError<BrandNameTaken>()(
  "BrandNameTaken",
  { name: Schema.String },
  { httpApiStatus: 409 },
) {}

// Yarns still reference the brand, so it cannot be deleted.
export class BrandInUse extends Schema.TaggedError<BrandInUse>()(
  "BrandInUse",
  { id: BrandId },
  { httpApiStatus: 409 },
) {}
