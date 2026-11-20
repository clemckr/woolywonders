import type {
  Pattern,
  PatternId,
  PatternSummary,
  ResourceId,
  ShareToken,
} from "@woolywonders/core";
import type { HttpClientError } from "effect/http";

import { MAX_FILE_SIZE_BYTES, MAX_PAGE_LIMIT } from "@woolywonders/core";
import { Context, Effect, Layer, Option, Schema } from "effect";

import { ApiClient } from "#/lib/api-client.ts";

export type PatternJson = typeof Pattern.json.Type;
export type PatternUpdate = typeof Pattern.jsonUpdate.Type;

// The file is over `MAX_FILE_SIZE_BYTES`: seen here before sending, or by the server's 413.
export class FileTooLarge extends Schema.TaggedError<FileTooLarge>()("FileTooLarge", {}) {}

// Files are served to the signed-in owner, and to the viewers of a Shared Pattern, by the API, on the app's own origin.
export const patternFileUrl = (id: PatternId) => `/api/patterns/${id}/file`;
export const resourceFileUrl = (id: PatternId, resourceId: ResourceId) =>
  `/api/patterns/${id}/resources/${resourceId}/file`;

// The multipart body of the file endpoints. The name or title is left to the server, which
// takes the file's.
const upload = (file: File) => {
  const body = new FormData();
  body.append("file", file);
  return body;
};

// Refuses a file over the limit without sending it.
const checkSize = (file: File) =>
  file.size > MAX_FILE_SIZE_BYTES ? Effect.fail(new FileTooLarge()) : Effect.void;

// The server answers a file over the limit with an empty 413, before any handler.
const tooLarge = (error: HttpClientError.HttpClientError) =>
  Effect.fail(error.response?.status === 413 ? new FileTooLarge() : error);

const titleOf = (title: string) => Option.liftPredicate(title.trim(), (text) => text !== "");

// The signed-in user's Patterns and their Resources through the `/api/patterns` endpoints.
// Failures keep their API error's tag, e.g. `PatternNotFound`.
export class PatternService extends Context.Service<PatternService>()(
  "woolywonders/web/features/patterns/PatternService",
  {
    make: Effect.gen(function* () {
      const api = yield* ApiClient;

      // Every page: the list is not paginated on screen. The per-user limit caps it.
      const listPatterns = Effect.gen(function* () {
        const patterns: Array<PatternSummary> = [];
        let total = Infinity;
        while (patterns.length < total) {
          const page = yield* api.patterns.list({
            query: { limit: MAX_PAGE_LIMIT, offset: patterns.length },
          });
          if (page.items.length === 0) break;
          patterns.push(...page.items);
          total = page.total;
        }
        return patterns;
      });

      const getPattern = (id: PatternId) => api.patterns.getById({ params: { id } });

      // A new Pattern is empty but for its name.
      const createPattern = (name: string) => api.patterns.create({ payload: { name } });

      // Replaces the whole Pattern; its Steps, Sections and Pattern Yarns keep the ids sent.
      const savePattern = (id: PatternId, payload: PatternUpdate) =>
        api.patterns.update({ params: { id }, payload });

      const removePattern = (id: PatternId) => api.patterns.remove({ params: { id } });

      // My notes on a Pattern: one per user, shared by every Project using it.
      const getMyNotes = (id: PatternId) =>
        api.patterns
          .getMyNotes({ params: { id } })
          .pipe(Effect.map(({ notes }) => Option.getOrElse(notes, () => "")));

      // An empty text clears them.
      const saveMyNotes = (id: PatternId, notes: string) =>
        api.patterns
          .saveMyNotes({
            params: { id },
            payload: { notes: Option.liftPredicate(notes, (text) => text.trim() !== "") },
          })
          .pipe(Effect.map((saved) => Option.getOrElse(saved.notes, () => "")));

      // Makes the Pattern a Shared Pattern; already shared, it keeps its link.
      const sharePattern = (id: PatternId) => api.patterns.share({ params: { id } });

      // Revokes the link: its viewers lose the Pattern.
      const unsharePattern = (id: PatternId) => api.patterns.unshare({ params: { id } });

      // Opens a share link: the signed-in user becomes a viewer of its Shared Pattern.
      const openShared = (token: ShareToken) => api.patterns.openShared({ params: { token } });

      // The Upload: a PDF Pattern named after its file.
      const uploadPattern = (file: File) =>
        checkSize(file).pipe(
          Effect.andThen(api.patterns.upload({ payload: upload(file) })),
          Effect.catchTag("HttpClientError", tooLarge),
        );

      const addLink = (id: PatternId, url: string, title: string) =>
        api.patterns.addLink({ params: { id }, payload: { url, title: titleOf(title) } });

      const addFile = (id: PatternId, file: File) =>
        checkSize(file).pipe(
          Effect.andThen(api.patterns.addFile({ params: { id }, payload: upload(file) })),
          Effect.catchTag("HttpClientError", tooLarge),
        );

      // An empty title clears it.
      const renameResource = (id: PatternId, resourceId: ResourceId, title: string) =>
        api.patterns.renameResource({
          params: { id, resourceId },
          payload: { title: titleOf(title) },
        });

      const reorderResources = (id: PatternId, ids: ReadonlyArray<ResourceId>) =>
        api.patterns.reorderResources({ params: { id }, payload: { ids } });

      const removeResource = (id: PatternId, resourceId: ResourceId) =>
        api.patterns.removeResource({ params: { id, resourceId } });

      return {
        uploadPattern,
        addLink,
        addFile,
        renameResource,
        reorderResources,
        removeResource,
        listPatterns,
        getPattern,
        createPattern,
        savePattern,
        removePattern,
        getMyNotes,
        saveMyNotes,
        sharePattern,
        unsharePattern,
        openShared,
      };
    }),
  },
) {
  static readonly layer = Layer.effect(PatternService, PatternService.make).pipe(
    Layer.provide(ApiClient.layer),
  );
}
