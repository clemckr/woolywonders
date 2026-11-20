import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api";

import { Authentication } from "#/core/auth/index.ts";
import { TooManyRequests } from "#/core/http/http-errors.ts";
import { InvalidFile, PatternUpload, ResourceUpload } from "#/shared/file.ts";
import { Page, PageParams } from "#/shared/pagination.ts";
import { StorageQuotaExceeded } from "#/shared/photo.ts";
import { ShortText } from "#/shared/text.ts";

import {
  HttpUrl,
  isUniqueBy,
  MAX_RESOURCES_PER_PATTERN,
  MyNotes,
  NotAWrittenPattern,
  Pattern,
  PatternId,
  PatternLimitReached,
  PatternNotFound,
  PatternSummary,
  Resource,
  ResourceId,
  ResourceLimitReached,
  ResourceNotFound,
  ShareLinkNotFound,
  ShareToken,
} from "./pattern-model.ts";

const ResourceTitle = Schema.Struct({ title: Schema.OptionFromNullOr(ShortText) });

// A Resource that is a link, titled or not.
export const ResourceLink = Schema.Struct({ url: HttpUrl, ...ResourceTitle.fields });
export type ResourceLink = typeof ResourceLink.Type;

// Every Resource of the Pattern exactly once, in their new order.
export const ResourceOrder = Schema.Struct({
  ids: Schema.Array(ResourceId).check(
    Schema.isMaxLength(MAX_RESOURCES_PER_PATTERN),
    isUniqueBy((id) => id, "each id must appear once"),
  ),
});
export type ResourceOrder = typeof ResourceOrder.Type;

// The handlers answer with a response of their own, to stream the file with
// its own content type and headers; the client reads any of them as bytes.
const FileBytes = (contentType: string) =>
  Schema.Uint8Array.pipe(HttpApiSchema.asUint8Array({ contentType }));

export class PatternApiGroup extends HttpApiGroup.make("patterns")
  .add(
    HttpApiEndpoint.get("list", "/", {
      query: PageParams,
      success: Page(PatternSummary),
    }),
    HttpApiEndpoint.get("getById", "/:id", {
      params: { id: PatternId },
      success: Pattern.json,
      error: PatternNotFound,
    }),
    HttpApiEndpoint.post("create", "/", {
      payload: Pattern.jsonCreate,
      success: Pattern.json.pipe(HttpApiSchema.status(201)),
      error: PatternLimitReached,
    }),
    HttpApiEndpoint.put("update", "/:id", {
      params: { id: PatternId },
      payload: Pattern.jsonUpdate,
      success: Pattern.json,
      error: [PatternNotFound, NotAWrittenPattern],
    }).annotate(
      OpenApi.Description,
      "Replaces the whole Pattern. Sections, Steps and Pattern Yarns keep the ids sent. A PDF Pattern takes a name and Author notes only",
    ),
    HttpApiEndpoint.delete("remove", "/:id", {
      params: { id: PatternId },
      success: HttpApiSchema.NoContent,
      error: PatternNotFound,
    }),
    HttpApiEndpoint.get("getMyNotes", "/:id/my-notes", {
      params: { id: PatternId },
      success: MyNotes,
      error: PatternNotFound,
    }),
    HttpApiEndpoint.put("saveMyNotes", "/:id/my-notes", {
      params: { id: PatternId },
      payload: MyNotes,
      success: MyNotes,
      error: PatternNotFound,
    }),
    HttpApiEndpoint.post("share", "/:id/share", {
      params: { id: PatternId },
      success: Pattern.json,
      error: PatternNotFound,
    }).annotate(
      OpenApi.Description,
      "Makes the Pattern a Shared Pattern with a new secret link. Already shared, it keeps its link",
    ),
    HttpApiEndpoint.delete("unshare", "/:id/share", {
      params: { id: PatternId },
      success: HttpApiSchema.NoContent,
      error: PatternNotFound,
    }).annotate(
      OpenApi.Description,
      "Revokes the link: viewers lose the Pattern, and it leaves their Projects with its Progress. Their My notes are kept",
    ),
    HttpApiEndpoint.post("openShared", "/shared/:token", {
      params: { token: ShareToken },
      success: Pattern.json,
      error: ShareLinkNotFound,
    }).annotate(
      OpenApi.Description,
      "Opens a share link: the signed-in user becomes a viewer of its Shared Pattern until it is revoked",
    ),
    HttpApiEndpoint.post("upload", "/upload", {
      payload: PatternUpload,
      success: Pattern.json.pipe(HttpApiSchema.status(201)),
      error: [PatternLimitReached, StorageQuotaExceeded, InvalidFile, TooManyRequests],
    }).annotate(OpenApi.Description, "Creates a PDF Pattern from a PDF of 20 MB at most"),
    HttpApiEndpoint.get("getFile", "/:id/file", {
      params: { id: PatternId },
      success: FileBytes("application/pdf"),
      error: PatternNotFound,
    }).annotate(OpenApi.Description, "The PDF of a PDF Pattern"),
    HttpApiEndpoint.post("addLink", "/:id/resources/link", {
      params: { id: PatternId },
      payload: ResourceLink,
      success: Resource.pipe(HttpApiSchema.status(201)),
      error: [PatternNotFound, ResourceLimitReached],
    }),
    HttpApiEndpoint.post("addFile", "/:id/resources/file", {
      params: { id: PatternId },
      payload: ResourceUpload,
      success: Resource.pipe(HttpApiSchema.status(201)),
      error: [
        PatternNotFound,
        ResourceLimitReached,
        StorageQuotaExceeded,
        InvalidFile,
        TooManyRequests,
      ],
    }).annotate(OpenApi.Description, "Adds a PDF or an image of 20 MB at most"),
    HttpApiEndpoint.put("reorderResources", "/:id/resources/order", {
      params: { id: PatternId },
      payload: ResourceOrder,
      success: Schema.Array(Resource),
      error: [PatternNotFound, ResourceNotFound],
    }),
    HttpApiEndpoint.patch("renameResource", "/:id/resources/:resourceId", {
      params: { id: PatternId, resourceId: ResourceId },
      payload: ResourceTitle,
      success: Resource,
      error: [PatternNotFound, ResourceNotFound],
    }),
    HttpApiEndpoint.delete("removeResource", "/:id/resources/:resourceId", {
      params: { id: PatternId, resourceId: ResourceId },
      success: HttpApiSchema.NoContent,
      error: [PatternNotFound, ResourceNotFound],
    }),
    HttpApiEndpoint.get("getResourceFile", "/:id/resources/:resourceId/file", {
      params: { id: PatternId, resourceId: ResourceId },
      success: FileBytes("application/octet-stream"),
      error: [PatternNotFound, ResourceNotFound],
    }).annotate(OpenApi.Description, "The file of a Resource, with its own content type"),
  )
  .middleware(Authentication)
  .prefix("/patterns")
  .annotateMerge(
    OpenApi.annotations({
      title: "Patterns",
      description: "Manage the signed-in user's Written Patterns, PDF Patterns and their Resources",
    }),
  ) {}
