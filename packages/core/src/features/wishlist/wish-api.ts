import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api";

import { Authentication } from "#/core/auth/index.ts";
import { ColorwayNotFound } from "#/features/directory/colorway-model.ts";
import { Page, PageParams } from "#/shared/pagination.ts";

import { Wish, WishAlreadyExists, WishId, WishNotFound } from "./wish-model.ts";

export class WishApiGroup extends HttpApiGroup.make("wishes")
  .add(
    HttpApiEndpoint.get("list", "/", {
      query: PageParams,
      success: Page(Wish.json),
    }).annotate(OpenApi.Description, "Colorway photo URLs point to 512px thumbnails"),
    HttpApiEndpoint.get("getById", "/:id", {
      params: { id: WishId },
      success: Wish.json,
      error: WishNotFound,
    }),
    HttpApiEndpoint.post("create", "/", {
      payload: Wish.jsonCreate,
      success: Wish.json.pipe(HttpApiSchema.status(201)),
      error: [ColorwayNotFound, WishAlreadyExists],
    }),
    HttpApiEndpoint.put("update", "/:id", {
      params: { id: WishId },
      payload: Wish.jsonUpdate,
      success: Wish.json,
      error: WishNotFound,
    }),
    HttpApiEndpoint.delete("remove", "/:id", {
      params: { id: WishId },
      success: HttpApiSchema.NoContent,
      error: WishNotFound,
    }),
  )
  .middleware(Authentication)
  .prefix("/wishes")
  .annotateMerge(
    OpenApi.annotations({
      title: "Wishlist",
      description: "Manage the colorways the signed-in user wishes for, and how many skeins",
    }),
  ) {}
