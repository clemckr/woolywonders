import { createFileRoute, notFound } from "@tanstack/react-router";
import { ProjectId } from "@woolywonders/core";
import { Option, Predicate, Schema } from "effect";

import { ProjectDetail } from "#/features/projects/components/project-detail.tsx";
import {
  ProjectNotFoundPage,
  ProjectsPageError,
  ProjectsPageSkeleton,
} from "#/features/projects/components/projects-page.tsx";
import { projectQueryOptions } from "#/features/projects/hooks/use-project.ts";

const decodeId = Schema.decodeUnknownOption(ProjectId);

export const Route = createFileRoute("/_authenticated/projects_/$projectId")({
  // An id that is not one, or that is not a Project of the user's, is not found.
  loader: async ({ context: { queryClient }, params }) => {
    const id = decodeId(params.projectId);
    if (Option.isNone(id)) throw notFound();
    try {
      await queryClient.ensureQueryData(projectQueryOptions(id.value));
    } catch (error) {
      throw Predicate.isTagged(error, "ProjectNotFound") ? notFound() : error;
    }
    return id.value;
  },
  pendingComponent: ProjectsPageSkeleton,
  pendingMs: 300,
  pendingMinMs: 300,
  errorComponent: ProjectsPageError,
  notFoundComponent: ProjectNotFoundPage,
  component: function Project() {
    return <ProjectDetail id={Route.useLoaderData()} />;
  },
});
