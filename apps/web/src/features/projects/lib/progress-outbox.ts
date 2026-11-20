import type { QueryClient } from "@tanstack/react-query";

import { Progress, ProjectId, ProjectPatternId } from "@woolywonders/core";
import { DateTime, Option, Predicate, Schema } from "effect";

import type { ProjectJson } from "#/features/projects/services/project-service.ts";

import { ProjectService } from "#/features/projects/services/project-service.ts";
import { runtime } from "#/lib/runtime.ts";

// Progress is saved on the device first, then synced, so Focus mode keeps working offline
// and a reload loses nothing. One entry per Project Pattern: its latest change, with when
// it was made, which the server compares to keep the latest change (ADR 0002).
const Entry = Schema.Struct({
  id: ProjectId,
  projectPatternId: ProjectPatternId,
  progress: Progress,
  changedAt: Schema.DateTimeUtcFromMillis,
});
type Entry = typeof Entry.Type;

const Outbox = Schema.fromJsonString(Schema.Array(Entry));
const KEY = "woolywonders/progress-outbox";

/** The changes not synced yet. */
export const pending = (): ReadonlyArray<Entry> =>
  Option.getOrElse(Schema.decodeUnknownOption(Outbox)(localStorage.getItem(KEY)), () => []);

const write = (entries: ReadonlyArray<Entry>) =>
  entries.length > 0
    ? localStorage.setItem(KEY, Schema.encodeSync(Outbox)(entries))
    : localStorage.removeItem(KEY);

const others = (projectPatternId: ProjectPatternId) =>
  pending().filter((entry) => entry.projectPatternId !== projectPatternId);

export interface ProgressInput {
  readonly id: ProjectId;
  readonly projectPatternId: ProjectPatternId;
  readonly progress: Progress;
}

/** Keeps a change on the device, replacing any older one of the same Project Pattern. */
export const queueProgress = (input: ProgressInput) =>
  write([...others(input.projectPatternId), { ...input, changedAt: DateTime.nowUnsafe() }]);

/**
 * Failures no retry can fix: the Project, its Pattern or the Step changed elsewhere, or the
 * Pattern is a PDF Pattern, which the screens only queue done or not for.
 */
export const isGone = (error: unknown) =>
  (
    ["ProjectNotFound", "ProjectPatternNotFound", "StepNotFound", "NotAWrittenPattern"] as const
  ).some((tag) => Predicate.isTagged(error, tag));

/**
 * Sends the change kept for a Project Pattern, if any, and resolves to the Progress the server
 * kept: that change, or a later one from another device. Rejects when it could not be sent; a
 * change that never can be is dropped.
 */
export const sendProgress = async (projectPatternId: ProjectPatternId) => {
  const entry = pending().find((each) => each.projectPatternId === projectPatternId);
  if (!entry) return undefined;
  // Kept if a newer change replaced it meanwhile.
  const settle = () =>
    write(
      pending().filter(
        (each) =>
          each.projectPatternId !== projectPatternId ||
          DateTime.toEpochMillis(each.changedAt) !== DateTime.toEpochMillis(entry.changedAt),
      ),
    );
  try {
    const saved = await runtime.runPromise(
      ProjectService.use((projects) =>
        projects.saveProgress(entry.id, projectPatternId, {
          ...entry.progress,
          changedAt: entry.changedAt,
        }),
      ),
    );
    settle();
    return saved;
  } catch (error) {
    if (isGone(error)) settle();
    throw error;
  }
};

/** A fetched Project with the changes not synced yet over it. */
export const withPending = (project: ProjectJson): ProjectJson => {
  const entries = pending();
  if (entries.length === 0) return project;
  return {
    ...project,
    patterns: project.patterns.map((each) => {
      const entry = entries.find(({ projectPatternId }) => projectPatternId === each.id);
      return entry ? { ...each, progress: entry.progress } : each;
    }),
  };
};

/** Sends what changed offline now and whenever the connection comes back. */
export const syncProgress = (queryClient: QueryClient) => {
  const sync = async () => {
    const entries = pending();
    if (entries.length === 0) return;
    // A change that could not be sent stays for the next time.
    await Promise.allSettled(entries.map((entry) => sendProgress(entry.projectPatternId)));
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["project"] }),
      queryClient.invalidateQueries({ queryKey: ["projects"] }),
    ]);
  };
  window.addEventListener("online", () => void sync());
  void sync();
};
