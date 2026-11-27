import { createFileRoute } from "@tanstack/react-router";

import {
  ProjectsPage,
  ProjectsPageError,
  ProjectsPageSkeleton,
} from "#/features/projects/components/projects-page.tsx";
import { projectsQueryOptions } from "#/features/projects/hooks/use-project.ts";
import i18n, { pageTitle } from "#/lib/i18n.ts";

export const Route = createFileRoute("/_authenticated/projects")({
  head: () => pageTitle(i18n.t("projects.title")),
  loader: ({ context: { queryClient } }) => queryClient.ensureQueryData(projectsQueryOptions),
  // Only for slow loads: fast ones render the page directly, without a flash.
  pendingComponent: ProjectsPageSkeleton,
  pendingMs: 300,
  pendingMinMs: 300,
  errorComponent: ProjectsPageError,
  component: ProjectsPage,
});
