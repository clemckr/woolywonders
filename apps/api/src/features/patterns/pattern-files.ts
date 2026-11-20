import type { FileContentType, PatternId, UserId } from "@woolywonders/core";

import { MAX_TEXT_LENGTH, ShortText } from "@woolywonders/core";
import { Schema } from "effect";

// A Pattern's PDF and its Resources' files live under its own prefix, so
// deleting it deletes them as a whole, and under its owner's, so deleting an
// account does too.
export const patternPrefix = (userId: UserId, id: PatternId) => `users/${userId}/patterns/${id}/`;

const startsWith = (bytes: Uint8Array, signature: ReadonlyArray<number>, offset = 0) =>
  signature.every((byte, index) => bytes[offset + index] === byte);

const ascii = (text: string) => Array.from(text, (char) => char.charCodeAt(0));

// What a file is, read from its first bytes alone: neither its name nor the
// content type it was sent with are trusted.
export const sniffContentType = (bytes: Uint8Array): FileContentType | undefined => {
  if (startsWith(bytes, ascii("%PDF-"))) return "application/pdf";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, ascii("RIFF")) && startsWith(bytes, ascii("WEBP"), 8)) return "image/webp";
  return undefined;
};

const decodeShortText = Schema.decodeUnknownOption(ShortText);

// The name an upload was sent with, without its folders, cut to what a
// `ShortText` allows. None when nothing valid is left.
export const shortTextFromFileName = (fileName: string) =>
  decodeShortText(
    Array.from(fileName.slice(Math.max(fileName.lastIndexOf("/"), fileName.lastIndexOf("\\")) + 1))
      .slice(0, MAX_TEXT_LENGTH)
      .join(""),
  );

const extensions: Record<FileContentType, ReadonlyArray<string>> = {
  "application/pdf": [".pdf"],
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
  "image/webp": [".webp"],
};

// The name a file is served under: its title, with the extension of its type
// unless it already ends with one.
export const fileNameOf = (title: string, contentType: FileContentType) =>
  extensions[contentType].some((extension) => title.toLowerCase().endsWith(extension))
    ? title
    : `${title}${extensions[contentType][0]}`;

// Shown in the browser rather than downloaded. The quoted name is plain ASCII
// for old clients; the encoded one carries the real name (RFC 6266).
export const inlineDisposition = (fileName: string) =>
  `inline; filename="${fileName.replace(/[^\w. -]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(
    fileName,
  ).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)}`;
