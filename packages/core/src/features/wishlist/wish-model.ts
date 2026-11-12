import { Schema } from "effect";
import { Model } from "effect/schema";

import { UserId } from "#/core/auth/index.ts";
import { Colorway, ColorwayId } from "#/features/directory/colorway-model.ts";

export const WishId = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("WishId"));
export type WishId = typeof WishId.Type;

// Skeins wanted.
export const Quantity = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 999 }));

export class Wish extends Model.Class<Wish>("Wish")({
  id: Model.UuidV7Insert(WishId),
  // The owner is taken from the session, never from the payload, and cannot
  // change after creation.
  userId: UserId.pipe(Model.FieldExcept(["update", "jsonCreate", "jsonUpdate"])),
  // One of the owner's colorways, wished for at most once, which cannot
  // change after creation.
  colorwayId: ColorwayId.pipe(Model.FieldExcept(["update", "jsonUpdate"])),
  quantity: Quantity,
  // Joined on every read, never written. Photos are storage keys in the
  // database and public URLs in JSON, like `Colorway`.
  colorway: Model.Field({ select: Colorway, json: Colorway.json }),
  createdAt: Model.DateTimeInsertFromDate,
  updatedAt: Model.DateTimeUpdateFromDate,
}) {}

export class WishNotFound extends Schema.TaggedError<WishNotFound>()(
  "WishNotFound",
  { id: WishId },
  { httpApiStatus: 404 },
) {}

export class WishAlreadyExists extends Schema.TaggedError<WishAlreadyExists>()(
  "WishAlreadyExists",
  { colorwayId: ColorwayId },
  { httpApiStatus: 409 },
) {}
