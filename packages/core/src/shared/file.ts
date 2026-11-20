import { Schema } from "effect";
import { Multipart } from "effect/http";
import { HttpApiSchema } from "effect/http-api";

import { ShortText } from "./text.ts";

// PDF Patterns' PDFs and Resource files across all of a user's Patterns.
// Photos do not count toward it, nor files toward `MAX_PHOTOS_PER_USER`.
export const MAX_FILES_PER_USER = 100;

// 20 MB, checked by the web before sending and by the server while reading.
export const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024;

export const FileContentType = Schema.Literals([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);
export type FileContentType = typeof FileContentType.Type;

// The browser's content type is not checked: the server reads the type from
// the file's first bytes. A file over the limit stops the upload with an
// empty 413. `maxFileSize` counts the part's own headers with the file, so it
// leaves them room and the server checks the last bytes once the file is
// read. `maxTotalSize` leaves room for the text field and the boundaries.
const asFileUpload = HttpApiSchema.asMultipart({
  maxParts: 2,
  maxFileSize: MAX_FILE_SIZE_BYTES + 1024,
  maxTotalSize: MAX_FILE_SIZE_BYTES + 1024 * 1024,
});

// The Upload of a PDF Pattern, named after its file unless given a name.
export const PatternUpload = Schema.Struct({
  file: Multipart.SingleFileSchema,
  name: Schema.optionalKey(ShortText),
}).pipe(asFileUpload);

// A Resource's file, a PDF or an image.
export const ResourceUpload = Schema.Struct({
  file: Multipart.SingleFileSchema,
  title: Schema.optionalKey(ShortText),
}).pipe(asFileUpload);

// The upload's first bytes are not those of an expected type, whatever its
// content type and extension.
export class InvalidFile extends Schema.TaggedError<InvalidFile>()(
  "InvalidFile",
  { expected: Schema.Array(FileContentType) },
  { httpApiStatus: 422 },
) {}
