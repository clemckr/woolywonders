import { Schema } from "effect";
import { Model } from "effect/schema";

import { UserId } from "#/core/auth/index.ts";
import { Colorway, ColorwayId } from "#/features/directory/colorway-model.ts";
import { Notes, ShortText } from "#/shared/text.ts";

export const SkeinId = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("SkeinId"));
export type SkeinId = typeof SkeinId.Type;

// Percentages of the skein left. There is no 0: a used-up skein leaves the
// stash.
export const Remaining = Schema.Literals([100, 90, 75, 50, 25, 10]);

export const MAX_SKEINS_PER_USER = 1000;

export class Skein extends Model.Class<Skein>("Skein")({
  id: Model.UuidV7Insert(SkeinId),
  // The owner is taken from the session, never from the payload, and cannot
  // change after creation.
  userId: UserId.pipe(Model.FieldExcept(["update", "jsonCreate", "jsonUpdate"])),
  // One of the owner's colorways, which cannot change after creation.
  colorwayId: ColorwayId.pipe(Model.FieldExcept(["update", "jsonUpdate"])),
  remaining: Remaining,
  dyeLot: Model.FieldOption(ShortText),
  notes: Model.FieldOption(Notes),
  // Joined on every read, never written. Photos are storage keys in the
  // database and public URLs in JSON, like `Colorway`.
  colorway: Model.Field({ select: Colorway, json: Colorway.json }),
  createdAt: Model.DateTimeInsertFromDate,
  updatedAt: Model.DateTimeUpdateFromDate,
}) {}

export const MAX_SKEINS_PER_ADD = 99;
export const MAX_DYE_LOTS_PER_ADD = 20;

const { dyeLot, ...sharedFields } = Skein.jsonCreate.fields;

// `count` skeins of each dye lot, otherwise identical, created together: all
// of them or none.
export const SkeinCreateMany = Schema.Struct({
  ...sharedFields,
  lots: Schema.NonEmptyArray(
    Schema.Struct({
      dyeLot,
      count: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: MAX_SKEINS_PER_ADD })),
    }),
  ).check(Schema.isMaxLength(MAX_DYE_LOTS_PER_ADD)),
});
export type SkeinCreateMany = typeof SkeinCreateMany.Type;

export class SkeinNotFound extends Schema.TaggedError<SkeinNotFound>()(
  "SkeinNotFound",
  { id: SkeinId },
  { httpApiStatus: 404 },
) {}

export class SkeinLimitReached extends Schema.TaggedError<SkeinLimitReached>()(
  "SkeinLimitReached",
  { limit: Schema.Int },
  { httpApiStatus: 409 },
) {}
