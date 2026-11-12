import { Schema, Struct } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api";

import { Authentication } from "#/core/auth/index.ts";
import { TooManyRequests } from "#/core/http/http-errors.ts";
import { Page, PageParams } from "#/shared/pagination.ts";
import { InvalidImage, PhotoUpload, StorageQuotaExceeded } from "#/shared/photo.ts";
import { ShortText } from "#/shared/text.ts";

import { BrandId, BrandLimitReached, BrandName, BrandNotFound } from "./brand-model.ts";
import {
  ColorChip,
  ColorFamily,
  Colorway,
  ColorwayId,
  ColorwayLimitReached,
  ColorwayNotFound,
} from "./colorway-model.ts";
import { Fiber, Yarn, YarnId, YarnLimitReached, YarnNotFound, YarnWeight } from "./yarn-model.ts";

// Every filter is optional. The values of one filter are OR'd and filters are
// AND'd. Repeat a key to pass several values (`?weight=fine&weight=light`).
export const YarnListParams = Schema.Struct({
  ...PageParams.fields,
  // Yarn, brand and colorway names and notes, ignoring case and accents.
  q: Schema.optionalKey(ShortText),
  brandId: Schema.optionalKey(Schema.Array(BrandId)),
  weight: Schema.optionalKey(Schema.Array(YarnWeight)),
  // Any fiber of the composition.
  fiber: Schema.optionalKey(Schema.Array(Fiber)),
  // Any of the yarn's colorways.
  colorFamily: Schema.optionalKey(Schema.Array(ColorFamily)),
  // `owned`: at least one skein in the stash.
  stock: Schema.optionalKey(Schema.Literals(["all", "owned", "none"])),
});
export type YarnListParams = typeof YarnListParams.Type;

// `colorChips` shows every colorway, in the order they are listed.
// `skeinCount` counts the stash skeins of all its colorways.
// `matchedColorwayIds` lists the colorways matching `q` or `colorFamily`,
// empty when neither is set.
export const YarnListItem = Schema.Struct({
  yarn: Yarn.json,
  brandName: Schema.String,
  colorwayCount: Schema.Int,
  colorChips: Schema.Array(ColorChip),
  skeinCount: Schema.Int,
  matchedColorwayIds: Schema.Array(ColorwayId),
});

// A yarn with its brand and colorways, saved at once by the edit form. The
// brand is the owner's of that name in any case, or a new one. Colorways with
// an id are updated, those without are created, and the yarn's other
// colorways are deleted with their skeins.
export const FullYarnPayload = Schema.Struct({
  brandName: BrandName,
  ...Struct.omit(Yarn.jsonUpdate.fields, ["brandId"]),
  colorways: Schema.NonEmptyArray(
    Schema.Struct({ id: Schema.optionalKey(ColorwayId), ...Colorway.jsonUpdate.fields }),
  ),
});

// The colorways in payload order.
export const FullYarn = Schema.Struct({ yarn: Yarn.json, colorways: Schema.Array(Colorway.json) });

export class YarnApiGroup extends HttpApiGroup.make("yarns")
  .add(
    HttpApiEndpoint.get("list", "/", {
      query: YarnListParams,
      success: Page(YarnListItem),
    }).annotate(
      OpenApi.Description,
      "Ordered by brand then yarn name. Cover photo URLs point to 512px thumbnails",
    ),
    HttpApiEndpoint.get("getById", "/:id", {
      params: { id: YarnId },
      success: Yarn.json,
      error: YarnNotFound,
    }),
    HttpApiEndpoint.post("create", "/", {
      payload: Yarn.jsonCreate,
      success: Yarn.json.pipe(HttpApiSchema.status(201)),
      error: [YarnLimitReached, BrandNotFound],
    }),
    HttpApiEndpoint.put("update", "/:id", {
      params: { id: YarnId },
      payload: Yarn.jsonUpdate,
      success: Yarn.json,
      error: [YarnNotFound, BrandNotFound],
    }),
    HttpApiEndpoint.post("createFull", "/full", {
      payload: FullYarnPayload,
      success: FullYarn.pipe(HttpApiSchema.status(201)),
      error: [BrandLimitReached, YarnLimitReached, ColorwayLimitReached, ColorwayNotFound],
    }),
    HttpApiEndpoint.put("updateFull", "/:id/full", {
      params: { id: YarnId },
      payload: FullYarnPayload,
      success: FullYarn,
      error: [YarnNotFound, BrandLimitReached, ColorwayLimitReached, ColorwayNotFound],
    }),
    HttpApiEndpoint.delete("remove", "/:id", {
      params: { id: YarnId },
      success: HttpApiSchema.NoContent,
      error: YarnNotFound,
    }).annotate(OpenApi.Description, "Also deletes the yarn's colorways and their skeins"),
    HttpApiEndpoint.put("setCoverPhoto", "/:id/cover-photo", {
      params: { id: YarnId },
      payload: PhotoUpload,
      success: Yarn.json,
      error: [YarnNotFound, StorageQuotaExceeded, InvalidImage, TooManyRequests],
    }),
    HttpApiEndpoint.delete("removeCoverPhoto", "/:id/cover-photo", {
      params: { id: YarnId },
      success: Yarn.json,
      error: YarnNotFound,
    }),
  )
  .middleware(Authentication)
  .prefix("/yarns")
  .annotateMerge(
    OpenApi.annotations({
      title: "Yarns",
      description: "Manage the yarns owned by the signed-in user",
    }),
  ) {}
