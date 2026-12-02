import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api";

import { Authentication } from "#/core/auth/index.ts";
import { TooManyRequests } from "#/core/http/http-errors.ts";
import { Page, PageParams } from "#/shared/pagination.ts";
import { InvalidImage, PhotoId, PhotoUpload, StorageQuotaExceeded } from "#/shared/photo.ts";

import {
  Colorway,
  ColorwayId,
  ColorwayLimitReached,
  ColorwayNotFound,
  ColorwayPhotoLimitReached,
} from "./colorway-model.ts";
import { YarnId, YarnNotFound } from "./yarn-model.ts";

// `skeinCount` counts the colorway's stash skeins.
export const ColorwayListItem = Schema.Struct({ ...Colorway.json.fields, skeinCount: Schema.Int });

export class ColorwayApiGroup extends HttpApiGroup.make("colorways")
  .add(
    HttpApiEndpoint.get("list", "/", {
      query: Schema.Struct({ ...PageParams.fields, yarnId: Schema.optionalKey(YarnId) }),
      success: Page(ColorwayListItem),
    }).annotate(
      OpenApi.Description,
      "Lists the colorways of a yarn or, without one, all the user's. Photo URLs point to 512px thumbnails",
    ),
    HttpApiEndpoint.get("getById", "/:id", {
      params: { id: ColorwayId },
      success: Colorway.json,
      error: ColorwayNotFound,
    }),
    HttpApiEndpoint.post("create", "/", {
      payload: Colorway.jsonCreate,
      success: Colorway.json.pipe(HttpApiSchema.status(201)),
      error: [YarnNotFound, ColorwayLimitReached],
    }),
    HttpApiEndpoint.put("update", "/:id", {
      params: { id: ColorwayId },
      payload: Colorway.jsonUpdate,
      success: Colorway.json,
      error: ColorwayNotFound,
    }),
    HttpApiEndpoint.delete("remove", "/:id", {
      params: { id: ColorwayId },
      success: HttpApiSchema.NoContent,
      error: ColorwayNotFound,
    }),
    HttpApiEndpoint.put("setCoverPhoto", "/:id/cover-photo", {
      params: { id: ColorwayId },
      payload: PhotoUpload,
      success: Colorway.json,
      error: [ColorwayNotFound, StorageQuotaExceeded, InvalidImage, TooManyRequests],
    }),
    HttpApiEndpoint.delete("removeCoverPhoto", "/:id/cover-photo", {
      params: { id: ColorwayId },
      success: Colorway.json,
      error: ColorwayNotFound,
    }),
    HttpApiEndpoint.post("addPhoto", "/:id/photos", {
      params: { id: ColorwayId },
      payload: PhotoUpload,
      success: Colorway.json,
      error: [
        ColorwayNotFound,
        ColorwayPhotoLimitReached,
        StorageQuotaExceeded,
        InvalidImage,
        TooManyRequests,
      ],
    }),
    HttpApiEndpoint.delete("removePhoto", "/:id/photos/:photoId", {
      params: { id: ColorwayId, photoId: PhotoId },
      success: Colorway.json,
      error: ColorwayNotFound,
    }),
    HttpApiEndpoint.put("setPhotoOrder", "/:id/photo-order", {
      params: { id: ColorwayId },
      payload: Schema.Struct({ photos: Schema.Array(PhotoId) }),
      success: Colorway.json,
      error: ColorwayNotFound,
    }),
  )
  .middleware(Authentication)
  .prefix("/colorways")
  .annotateMerge(
    OpenApi.annotations({
      title: "Colorways",
      description: "Manage the colorways of the yarns owned by the signed-in user",
    }),
  ) {}
