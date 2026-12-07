import { createFileRoute } from "@tanstack/react-router";

import { NewProject } from "#/features/projects/components/project-detail.tsx";
import i18n, { pageTitle } from "#/lib/i18n.ts";

export const Route = createFileRoute("/_authenticated/projects_/new")({
  head: () => pageTitle(i18n.t("projects.new")),
  component: NewProject,
});
