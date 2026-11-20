import { Api, CurrentUser, MAX_FILE_SIZE_BYTES } from "@woolywonders/core";
import { Effect, FileSystem, Layer } from "effect";
import { HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

import type { StoredFile } from "#/features/patterns/pattern-service.ts";

import { AuthenticationLayer } from "#/core/auth/auth-middleware-layer.ts";
import { makeUploadRateLimit, RateLimiterLayer } from "#/core/http/rate-limit.ts";
import { inlineDisposition } from "#/features/patterns/pattern-files.ts";
import { PatternService } from "#/features/patterns/pattern-service.ts";

// A file is private to who may read its Pattern, so the API serves its bytes
// itself: under the type its first bytes had at upload, which the browser
// may not second-guess, and kept out of every cache.
const fileResponse = ({ bytes, contentType, name }: StoredFile) =>
  HttpServerResponse.uint8Array(bytes, {
    contentType,
    headers: {
      "content-disposition": inlineDisposition(name),
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });

export const PatternHttpHandlersNoDeps = HttpApiBuilder.group(
  Api,
  "patterns",
  Effect.fn(function* (handlers) {
    const patterns = yield* PatternService;
    const uploadRateLimit = yield* makeUploadRateLimit;
    const fs = yield* FileSystem.FileSystem;

    // The multipart limit stops a file over the size limit while it is read,
    // give or take the part's headers it counts with it: the file itself is
    // measured here, and answered the same empty 413.
    const tooLarge = (path: string) =>
      fs.stat(path).pipe(
        Effect.orDie,
        Effect.map((info) => Number(info.size) > MAX_FILE_SIZE_BYTES),
      );
    const payloadTooLarge = HttpServerResponse.empty({ status: 413 });

    return handlers.handleAll({
      list: Effect.fn(function* ({ query }) {
        const user = yield* CurrentUser;
        return yield* patterns.list(user.id, query);
      }),
      getById: Effect.fn(function* ({ params }) {
        const user = yield* CurrentUser;
        return yield* patterns.findById(user.id, params.id);
      }),
      create: Effect.fn(function* ({ payload }) {
        const user = yield* CurrentUser;
        return yield* patterns.create(user.id, payload);
      }),
      update: Effect.fn(function* ({ params, payload }) {
        const user = yield* CurrentUser;
        return yield* patterns.update(user.id, params.id, payload);
      }),
      remove: Effect.fn(function* ({ params }) {
        const user = yield* CurrentUser;
        yield* patterns.remove(user.id, params.id);
      }),
      getMyNotes: Effect.fn(function* ({ params }) {
        const user = yield* CurrentUser;
        return yield* patterns.findMyNotes(user.id, params.id);
      }),
      saveMyNotes: Effect.fn(function* ({ params, payload }) {
        const user = yield* CurrentUser;
        return yield* patterns.saveMyNotes(user.id, params.id, payload);
      }),
      share: Effect.fn(function* ({ params }) {
        const user = yield* CurrentUser;
        return yield* patterns.share(user.id, params.id);
      }),
      unshare: Effect.fn(function* ({ params }) {
        const user = yield* CurrentUser;
        yield* patterns.unshare(user.id, params.id);
      }),
      openShared: Effect.fn(function* ({ params }) {
        const user = yield* CurrentUser;
        return yield* patterns.openShared(user.id, params.token);
      }),
      upload: Effect.fn(function* ({ payload }) {
        const user = yield* CurrentUser;
        const { path, name: fileName } = payload.file;
        if (yield* tooLarge(path)) return payloadTooLarge;
        return yield* patterns.upload(user.id, {
          path,
          fileName,
          ...(payload.name === undefined ? {} : { name: payload.name }),
        });
      }, uploadRateLimit),
      getFile: Effect.fn(function* ({ params }) {
        const user = yield* CurrentUser;
        return fileResponse(yield* patterns.findFile(user.id, params.id));
      }),
      addLink: Effect.fn(function* ({ params, payload }) {
        const user = yield* CurrentUser;
        return yield* patterns.addLink(user.id, params.id, payload);
      }),
      addFile: Effect.fn(function* ({ params, payload }) {
        const user = yield* CurrentUser;
        const { path, name: fileName } = payload.file;
        if (yield* tooLarge(path)) return payloadTooLarge;
        return yield* patterns.addFile(user.id, params.id, {
          path,
          fileName,
          ...(payload.title === undefined ? {} : { title: payload.title }),
        });
      }, uploadRateLimit),
      reorderResources: Effect.fn(function* ({ params, payload }) {
        const user = yield* CurrentUser;
        return yield* patterns.reorderResources(user.id, params.id, payload);
      }),
      renameResource: Effect.fn(function* ({ params, payload }) {
        const user = yield* CurrentUser;
        return yield* patterns.renameResource(user.id, params.id, params.resourceId, payload.title);
      }),
      removeResource: Effect.fn(function* ({ params }) {
        const user = yield* CurrentUser;
        yield* patterns.removeResource(user.id, params.id, params.resourceId);
      }),
      getResourceFile: Effect.fn(function* ({ params }) {
        const user = yield* CurrentUser;
        return fileResponse(
          yield* patterns.findResourceFile(user.id, params.id, params.resourceId),
        );
      }),
    });
  }),
);

export const PatternHttpHandlers = PatternHttpHandlersNoDeps.pipe(
  Layer.provide([PatternService.layer, AuthenticationLayer, RateLimiterLayer]),
);
