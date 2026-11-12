import { Schema } from "effect";
import { Multipart } from "effect/http";
import { HttpApiSchema } from "effect/http-api";
import { Model } from "effect/schema";

// Yarn covers, colorway covers and colorway photos across all of a user's
// yarns. Catalog photos shown through an import do not count.
export const MAX_PHOTOS_PER_USER = 300;

export const PhotoId = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("PhotoId"));
export type PhotoId = typeof PhotoId.Type;

// A storage key in the database, a public URL in JSON: the API maps one to
// the other, to a WebP thumbnail in lists and full-size WebP elsewhere. Set
// through the photo endpoints, never through the create and update payloads.
export const CoverPhoto = Model.FieldOption(
  Model.FieldOnly(["select", "insert", "json"])(Schema.String),
);

const PHOTO_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];

// `maxTotalSize` would otherwise default to the server's 1 MB body limit.
export const PhotoUpload = Schema.Struct({
  file: Multipart.SingleFileSchema.check(
    Schema.makeFilter(
      (file) =>
        PHOTO_CONTENT_TYPES.includes(file.contentType) ||
        `expected one of ${PHOTO_CONTENT_TYPES.join(", ")}`,
    ),
  ),
}).pipe(HttpApiSchema.asMultipart({ maxParts: 1, maxFileSize: "10 MB", maxTotalSize: "11 MB" }));

export class StorageQuotaExceeded extends Schema.TaggedError<StorageQuotaExceeded>()(
  "StorageQuotaExceeded",
  { limit: Schema.Int },
  { httpApiStatus: 409 },
) {}

// The upload is not a photo the server can decode, whatever its content type.
export class InvalidImage extends Schema.TaggedError<InvalidImage>()(
  "InvalidImage",
  { message: Schema.String },
  { httpApiStatus: 422 },
) {}
