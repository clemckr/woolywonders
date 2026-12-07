import type { PatternId, ProjectId } from "@woolywonders/core";

import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Predicate } from "effect";

import type { ProgressInput } from "#/features/projects/lib/progress-outbox.ts";
import type { ProjectJson, ProjectUpdate } from "#/features/projects/services/project-service.ts";

import {
  isGone,
  queueProgress,
  sendProgress,
  withPending,
} from "#/features/projects/lib/progress-outbox.ts";
import { ProjectService } from "#/features/projects/services/project-service.ts";
import { runtime } from "#/lib/runtime.ts";

export const projectsQueryOptions = queryOptions({
  queryKey: ["projects"],
  queryFn: ({ signal }) =>
    runtime.runPromise(
      ProjectService.use((projects) => projects.listProjects()),
      { signal },
    ),
});

// Under `projects`, so the Project mutations refresh it too.
export const projectsHoldingQueryOptions = (patternId: PatternId) =>
  queryOptions({
    queryKey: ["projects", { patternId }],
    queryFn: ({ signal }) =>
      runtime.runPromise(
        ProjectService.use((projects) => projects.listProjects(patternId)),
        { signal },
      ),
  });

export const projectQueryOptions = (id: ProjectId) =>
  queryOptions({
    queryKey: ["project", id],
    // Changes not synced yet show over what the server has.
    queryFn: ({ signal }) =>
      runtime
        .runPromise(
          ProjectService.use((projects) => projects.getProject(id)),
          { signal },
        )
        .then(withPending),
  });

const API_ERRORS = [
  "ProjectNotFound",
  "ProjectLimitReached",
  "ProjectNameTaken",
  "ProjectPatternNotFound",
  "StepNotFound",
  "PatternYarnNotFound",
  "PatternNotFound",
  "ColorwayNotFound",
  "NotAWrittenPattern",
] as const;

/** The `errors.*` key of a failed Project request. */
export const projectErrorKey = (error: unknown) =>
  API_ERRORS.find((tag) => Predicate.isTagged(error, tag)) ?? "unknown";

/** A Project as an update sends it: its name and its Project Patterns without their Progress. */
export const toUpdate = (project: ProjectJson): ProjectUpdate => ({
  name: project.name,
  patterns: project.patterns.map(({ id, patternId, yarns }) => ({ id, patternId, yarns })),
});

/** The cached Project with one of its Patterns' Progress replaced. */
export const withProgress = (
  project: ProjectJson | undefined,
  { projectPatternId, progress }: Omit<ProgressInput, "id">,
): ProjectJson | undefined =>
  project && {
    ...project,
    patterns: project.patterns.map((each) =>
      each.id === projectPatternId ? { ...each, progress } : each,
    ),
  };

export function useProjectMutations() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["projects"] });
  const store = (project: ProjectJson) => {
    queryClient.setQueryData(projectQueryOptions(project.id).queryKey, project);
    return invalidate();
  };

  const create = useMutation({
    mutationFn: (input: {
      name: string;
      patternIds?: ReadonlyArray<PatternId>;
      numbered?: boolean;
    }) =>
      runtime.runPromise(
        ProjectService.use((projects) =>
          projects.createProject(input.name, input.patternIds, input.numbered),
        ),
      ),
    onSuccess: store,
  });

  const update = useMutation({
    mutationFn: (input: { id: ProjectId; payload: ProjectUpdate }) =>
      runtime.runPromise(
        ProjectService.use((projects) => projects.saveProject(input.id, input.payload)),
      ),
    onSuccess: (project) => {
      const renamed =
        queryClient.getQueryData(projectQueryOptions(project.id).queryKey)?.name !== project.name;
      // The tab title shows the name: worked out again by the route's `head`.
      if (renamed) void router.invalidate();
      return store(project);
    },
  });

  const remove = useMutation({
    mutationFn: (id: ProjectId) =>
      runtime.runPromise(ProjectService.use((projects) => projects.removeProject(id))),
    onSuccess: (_, id) => {
      queryClient.removeQueries({ queryKey: projectQueryOptions(id).queryKey });
      return invalidate();
    },
  });

  // The done mark, from outside Focus mode. Shown at once and kept on the device, synced
  // later when offline; only a change that can never be saved is put back.
  const progress = useMutation({
    networkMode: "always",
    mutationFn: async (input: ProgressInput) => {
      queueProgress(input);
      await sendProgress(input.projectPatternId).catch((error: unknown) => {
        if (isGone(error)) throw error;
      });
    },
    onMutate: (input) => {
      const { queryKey } = projectQueryOptions(input.id);
      const before = queryClient.getQueryData(queryKey);
      queryClient.setQueryData(queryKey, (project) => withProgress(project, input));
      return before;
    },
    onError: (_error, input, before) =>
      queryClient.setQueryData(projectQueryOptions(input.id).queryKey, before),
    onSuccess: invalidate,
  });

  return { create, update, remove, progress };
}
