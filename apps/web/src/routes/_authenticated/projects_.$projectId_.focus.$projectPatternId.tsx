import { createFileRoute, notFound } from "@tanstack/react-router";
import { ProjectId, ProjectPatternId } from "@woolywonders/core";
import { Option, Predicate, Schema } from "effect";

import { patternQueryOptions } from "#/features/patterns/hooks/use-pattern.ts";
import { FocusMode } from "#/features/projects/components/focus-mode.tsx";
import {
  ProjectNotFoundPage,
  ProjectsPageError,
  ProjectsPageSkeleton,
} from "#/features/projects/components/projects-page.tsx";
import { projectQueryOptions } from "#/features/projects/hooks/use-project.ts";
import i18n, { pageTitle } from "#/lib/i18n.ts";

const decodeProjectId = Schema.decodeUnknownOption(ProjectId);
const decodeProjectPatternId = Schema.decodeUnknownOption(ProjectPatternId);

export const Route = createFileRoute(
  "/_authenticated/projects_/$projectId_/focus/$projectPatternId",
)({
  // Fetched anew each time: Focus mode starts from the Progress and the Steps as saved, not
  // as last seen. Ids that are not the user's are not found.
  loader: async ({ context: { queryClient }, params }) => {
    const projectId = decodeProjectId(params.projectId);
    const projectPatternId = decodeProjectPatternId(params.projectPatternId);
    if (Option.isNone(projectId) || Option.isNone(projectPatternId)) throw notFound();
    try {
      const project = await queryClient.fetchQuery(projectQueryOptions(projectId.value));
      const item = project.patterns.find((each) => each.id === projectPatternId.value);
      if (!item) throw notFound();
      await queryClient.fetchQuery(patternQueryOptions(item.patternId));
    } catch (error) {
      throw ["ProjectNotFound", "PatternNotFound"].some((tag) => Predicate.isTagged(error, tag))
        ? notFound()
        : error;
    }
    return { projectId: projectId.value, projectPatternId: projectPatternId.value };
  },
  head: ({ match: { context }, loaderData }) => {
    const name =
      loaderData &&
      context.queryClient
        .getQueryData(projectQueryOptions(loaderData.projectId).queryKey)
        ?.name.trim();
    return pageTitle(name || i18n.t("projects.untitled"));
  },
  pendingComponent: ProjectsPageSkeleton,
  pendingMs: 300,
  pendingMinMs: 300,
  errorComponent: ProjectsPageError,
  notFoundComponent: ProjectNotFoundPage,
  component: function Focus() {
    return <FocusMode {...Route.useLoaderData()} />;
  },
});
