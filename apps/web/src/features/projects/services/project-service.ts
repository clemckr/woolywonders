import type {
  PatternId,
  ProgressSave,
  Project,
  ProjectId,
  ProjectPatternId,
  ProjectSummary,
} from "@woolywonders/core";

import { MAX_PAGE_LIMIT } from "@woolywonders/core";
import { Context, Effect, Layer, Option } from "effect";

import { ApiClient } from "#/lib/api-client.ts";

export type ProjectJson = typeof Project.json.Type;
export type ProjectUpdate = typeof Project.jsonUpdate.Type;

// The signed-in user's Projects through the `/api/projects` endpoints.
// Failures keep their API error's tag, e.g. `ProjectNotFound`.
export class ProjectService extends Context.Service<ProjectService>()(
  "woolywonders/web/features/projects/ProjectService",
  {
    make: Effect.gen(function* () {
      const api = yield* ApiClient;

      // Every page: the list is not paginated on screen. The per-user limit caps it.
      // With a Pattern, only the Projects holding it.
      const listProjects = Effect.fnUntraced(function* (patternId?: PatternId) {
        const projects: Array<ProjectSummary> = [];
        let total = Infinity;
        while (projects.length < total) {
          const page = yield* api.projects.list({
            query: {
              limit: MAX_PAGE_LIMIT,
              offset: projects.length,
              ...(patternId && { patternId }),
            },
          });
          if (page.items.length === 0) break;
          projects.push(...page.items);
          total = page.total;
        }
        return projects;
      });

      const getProject = (id: ProjectId) => api.projects.getById({ params: { id } });

      // A new Project holds the given Patterns, each with fresh Progress. A `numbered` name,
      // one the user did not type, takes the first free of "Name", "Name 2", "Name 3"…
      // The per-user limit ends the search.
      const createProject = Effect.fnUntraced(function* (
        name: string,
        patternIds: ReadonlyArray<PatternId> = [],
        numbered = false,
      ) {
        for (let n = 1; ; n++) {
          const created = yield* api.projects
            .create({ payload: { name: n === 1 ? name : `${name} ${n}`, patternIds } })
            .pipe(
              Effect.asSome,
              Effect.catchTag("ProjectNameTaken", (error) =>
                numbered ? Effect.succeedNone : Effect.fail(error),
              ),
            );
          if (Option.isSome(created)) return created.value;
        }
      });

      // Replaces the name and the Project Patterns; those sent with a known id keep their
      // Progress.
      const saveProject = (id: ProjectId, payload: ProjectUpdate) =>
        api.projects.update({ params: { id }, payload });

      const removeProject = (id: ProjectId) => api.projects.remove({ params: { id } });

      const saveProgress = (
        id: ProjectId,
        projectPatternId: ProjectPatternId,
        payload: ProgressSave,
      ) => api.projects.saveProgress({ params: { id, projectPatternId }, payload });

      return {
        listProjects,
        getProject,
        createProject,
        saveProject,
        removeProject,
        saveProgress,
      };
    }),
  },
) {
  static readonly layer = Layer.effect(ProjectService, ProjectService.make).pipe(
    Layer.provide(ApiClient.layer),
  );
}
