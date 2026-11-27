import type { QueryClient } from "@tanstack/react-query";
import type { PatternId, Resource } from "@woolywonders/core";
import type { Effect } from "effect";
import type { TFunction } from "i18next";

import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { notFound, redirect, useRouter } from "@tanstack/react-router";
import {
  InvalidFile,
  MAX_FILE_SIZE_BYTES,
  ResourceLimitReached,
  ShareToken,
  StorageQuotaExceeded,
} from "@woolywonders/core";
import { Option, Predicate, Schema } from "effect";

import type { PatternUpdate } from "#/features/patterns/services/pattern-service.ts";

import { FileTooLarge, PatternService } from "#/features/patterns/services/pattern-service.ts";
import { runtime } from "#/lib/runtime.ts";

export const patternsQueryOptions = queryOptions({
  queryKey: ["patterns"],
  queryFn: ({ signal }) =>
    runtime.runPromise(
      PatternService.use((patterns) => patterns.listPatterns),
      { signal },
    ),
});

export const patternQueryOptions = (id: PatternId) =>
  queryOptions({
    queryKey: ["pattern", id],
    queryFn: ({ signal }) =>
      runtime.runPromise(
        PatternService.use((patterns) => patterns.getPattern(id)),
        { signal },
      ),
  });

// My notes on a Pattern, as text: empty when there are none.
export const myNotesQueryOptions = (id: PatternId) =>
  queryOptions({
    queryKey: ["pattern", id, "my-notes"],
    queryFn: ({ signal }) =>
      runtime.runPromise(
        PatternService.use((patterns) => patterns.getMyNotes(id)),
        { signal },
      ),
  });

export const saveMyNotes = (input: { id: PatternId; notes: string }) =>
  runtime.runPromise(PatternService.use((patterns) => patterns.saveMyNotes(input.id, input.notes)));

const decodeToken = Schema.decodeUnknownOption(ShareToken);

/**
 * The loader of a share link: makes the signed-in user a viewer of its Shared Pattern, then
 * goes to that Pattern. A link that was revoked, replaced or never existed is not found.
 */
export const openSharedLink = async (queryClient: QueryClient, token: string) => {
  const decoded = decodeToken(token);
  if (Option.isNone(decoded)) throw notFound();
  const pattern = await runtime
    .runPromise(PatternService.use((patterns) => patterns.openShared(decoded.value)))
    .catch((error: unknown) => {
      throw Predicate.isTagged(error, "ShareLinkNotFound") ? notFound() : error;
    });
  queryClient.setQueryData(patternQueryOptions(pattern.id).queryKey, pattern);
  void queryClient.invalidateQueries({ queryKey: ["patterns"] });
  throw redirect({ to: "/patterns/$patternId", params: { patternId: pattern.id }, replace: true });
};

const API_ERRORS = [
  "PatternNotFound",
  "PatternLimitReached",
  "ResourceNotFound",
  "NotAWrittenPattern",
] as const;

/** The `errors.*` key of a failed Pattern request. */
export const patternErrorKey = (error: unknown) =>
  API_ERRORS.find((tag) => Predicate.isTagged(error, tag)) ?? "unknown";

/** What a failed Pattern request says: the problem and the way out. */
export const patternErrorText = (t: TFunction, error: unknown) => {
  if (error instanceof FileTooLarge)
    return t("errors.FileTooLarge", { max: MAX_FILE_SIZE_BYTES / 1024 ** 2 });
  if (error instanceof InvalidFile)
    return t(error.expected.length > 1 ? "errors.InvalidFile" : "errors.InvalidPdf");
  // On the Patterns' endpoints the quota is the files', not the photos'.
  if (error instanceof StorageQuotaExceeded)
    return t("errors.FileQuotaExceeded", { limit: error.limit });
  if (error instanceof ResourceLimitReached)
    return t("errors.ResourceLimitReached", { limit: error.limit });
  return t(`errors.${patternErrorKey(error)}`);
};

type Patterns = PatternService["Service"];
type ResourceFailure = Effect.Error<
  ReturnType<
    Patterns["addLink" | "addFile" | "renameResource" | "reorderResources" | "removeResource"]
  >
>;

/** One change to a Pattern's Resources, which then show as that change leaves them. */
export function useResourceChange(id: PatternId) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (
      work: (patterns: Patterns) => Effect.Effect<ReadonlyArray<Resource>, ResourceFailure>,
    ) => runtime.runPromise(PatternService.use(work)),
    onSuccess: (resources) =>
      queryClient.setQueryData(
        patternQueryOptions(id).queryKey,
        (pattern) => pattern && { ...pattern, resources },
      ),
  });
}

export function usePatternMutations() {
  const queryClient = useQueryClient();
  const router = useRouter();
  // Projects show their Patterns' names, and a deleted Step moves their Progress.
  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["patterns"] }),
      queryClient.invalidateQueries({ queryKey: ["project"] }),
      queryClient.invalidateQueries({ queryKey: ["projects"] }),
    ]);

  const create = useMutation({
    mutationFn: (name: string) =>
      runtime.runPromise(PatternService.use((patterns) => patterns.createPattern(name))),
    onSuccess: (pattern) => {
      queryClient.setQueryData(patternQueryOptions(pattern.id).queryKey, pattern);
      return invalidate();
    },
  });

  const upload = useMutation({
    mutationFn: (file: File) =>
      runtime.runPromise(PatternService.use((patterns) => patterns.uploadPattern(file))),
    onSuccess: (pattern) => {
      queryClient.setQueryData(patternQueryOptions(pattern.id).queryKey, pattern);
      return invalidate();
    },
  });

  const update = useMutation({
    mutationFn: (input: { id: PatternId; payload: PatternUpdate }) =>
      runtime.runPromise(
        PatternService.use((patterns) => patterns.savePattern(input.id, input.payload)),
      ),
    onSuccess: (pattern) => {
      const { queryKey } = patternQueryOptions(pattern.id);
      const renamed = queryClient.getQueryData(queryKey)?.name !== pattern.name;
      queryClient.setQueryData(queryKey, pattern);
      // The tab title shows the name: worked out again by the route's `head`.
      if (renamed) void router.invalidate();
      return invalidate();
    },
  });

  const remove = useMutation({
    mutationFn: (id: PatternId) =>
      runtime.runPromise(PatternService.use((patterns) => patterns.removePattern(id))),
    onSuccess: (_, id) => {
      queryClient.removeQueries({ queryKey: patternQueryOptions(id).queryKey });
      return invalidate();
    },
  });

  const share = useMutation({
    mutationFn: (id: PatternId) =>
      runtime.runPromise(PatternService.use((patterns) => patterns.sharePattern(id))),
    onSuccess: (pattern) =>
      queryClient.setQueryData(patternQueryOptions(pattern.id).queryKey, pattern),
  });

  // Its viewers lose it at once; here only the link goes.
  const unshare = useMutation({
    mutationFn: (id: PatternId) =>
      runtime.runPromise(PatternService.use((patterns) => patterns.unsharePattern(id))),
    onSuccess: (_, id) =>
      queryClient.setQueryData(
        patternQueryOptions(id).queryKey,
        (pattern) => pattern && { ...pattern, shareToken: Option.none() },
      ),
  });

  return { create, upload, update, remove, share, unshare };
}
