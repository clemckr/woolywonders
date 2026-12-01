import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api";

import { Authentication } from "#/core/auth/index.ts";
import { ColorwayNotFound } from "#/features/directory/colorway-model.ts";
import { Page, PageParams } from "#/shared/pagination.ts";

import {
  Skein,
  SkeinCreateMany,
  SkeinId,
  SkeinLimitReached,
  SkeinNotFound,
} from "./skein-model.ts";

export class SkeinApiGroup extends HttpApiGroup.make("skeins")
  .add(
    HttpApiEndpoint.get("list", "/", {
      query: PageParams,
      success: Page(Skein.json),
    }).annotate(OpenApi.Description, "Colorway photo URLs point to 512px thumbnails"),
    HttpApiEndpoint.get("getById", "/:id", {
      params: { id: SkeinId },
      success: Skein.json,
      error: SkeinNotFound,
    }),
    HttpApiEndpoint.post("create", "/", {
      payload: Skein.jsonCreate,
      success: Skein.json.pipe(HttpApiSchema.status(201)),
      error: [ColorwayNotFound, SkeinLimitReached],
    }),
    HttpApiEndpoint.post("createMany", "/batch", {
      payload: SkeinCreateMany,
      success: Schema.Array(Skein.json).pipe(HttpApiSchema.status(201)),
      error: [ColorwayNotFound, SkeinLimitReached],
    }),
    HttpApiEndpoint.put("update", "/:id", {
      params: { id: SkeinId },
      payload: Skein.jsonUpdate,
      success: Skein.json,
      error: SkeinNotFound,
    }),
    HttpApiEndpoint.delete("remove", "/:id", {
      params: { id: SkeinId },
      success: HttpApiSchema.NoContent,
      error: SkeinNotFound,
    }),
  )
  .middleware(Authentication)
  .prefix("/skeins")
  .annotateMerge(
    OpenApi.annotations({
      title: "Stash",
      description: "Manage the skeins the signed-in user has in stash, by colorway",
    }),
  ) {}
