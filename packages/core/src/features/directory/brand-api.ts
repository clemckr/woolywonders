import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api";

import { Authentication } from "#/core/auth/index.ts";
import { Page, PageParams } from "#/shared/pagination.ts";

import {
  Brand,
  BrandId,
  BrandInUse,
  BrandLimitReached,
  BrandNameTaken,
  BrandNotFound,
} from "./brand-model.ts";

export class BrandApiGroup extends HttpApiGroup.make("brands")
  .add(
    HttpApiEndpoint.get("list", "/", {
      query: PageParams,
      success: Page(Brand.json),
    }),
    HttpApiEndpoint.get("getById", "/:id", {
      params: { id: BrandId },
      success: Brand.json,
      error: BrandNotFound,
    }),
    HttpApiEndpoint.post("create", "/", {
      payload: Brand.jsonCreate,
      success: Brand.json.pipe(HttpApiSchema.status(201)),
      error: [BrandLimitReached, BrandNameTaken],
    }),
    HttpApiEndpoint.put("update", "/:id", {
      params: { id: BrandId },
      payload: Brand.jsonUpdate,
      success: Brand.json,
      error: [BrandNotFound, BrandNameTaken],
    }),
    HttpApiEndpoint.delete("remove", "/:id", {
      params: { id: BrandId },
      success: HttpApiSchema.NoContent,
      error: [BrandNotFound, BrandInUse],
    }),
  )
  .middleware(Authentication)
  .prefix("/brands")
  .annotateMerge(
    OpenApi.annotations({
      title: "Brands",
      description: "Manage the yarn brands owned by the signed-in user",
    }),
  ) {}
