import type { ProjectSummary } from "@woolywonders/core";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { ProjectId } from "@woolywonders/core";
import { DateTime } from "effect";
import { render } from "vitest-browser-react";

import { projectsQueryOptions } from "#/features/projects/hooks/use-project.ts";
import i18n from "#/lib/i18n.ts";

import { ProjectsPage } from "./projects-page.tsx";

const renderPage = async (projects: Array<ProjectSummary>) => {
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(projectsQueryOptions.queryKey, projects);
  const router = createRouter({
    routeTree: createRootRoute({ component: ProjectsPage }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  await i18n.changeLanguage("fr");
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
};

test("an empty list says what a Project is for and invites making one", async () => {
  const screen = await renderPage([]);
  await expect.element(screen.getByText(i18n.t("projects.empty.title"))).toBeVisible();
  await expect.element(screen.getByText(/garde ta place/)).toBeVisible();
  await expect.element(screen.getByRole("button", { name: i18n.t("projects.new") })).toBeVisible();
});

test("each Project shows how many of its Patterns are done and links to itself", async () => {
  const id = ProjectId.make("019a1200-0000-7000-8000-000000000000");
  const updatedAt = DateTime.makeUnsafe("2026-03-04T10:00:00Z");
  const screen = await renderPage([
    { id, name: "Layette", createdAt: updatedAt, updatedAt, patternCount: 3, doneCount: 1 },
  ]);
  await expect
    .element(screen.getByText(i18n.t("projects.count", { count: 1 }), { exact: true }))
    .toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "Layette" }))
    .toHaveAttribute("href", `/projects/${id}`);
  await expect.element(screen.getByText(/1 modèle terminé sur 3/)).toBeVisible();
  // Deleting takes a second click.
  await screen
    .getByRole("button", { name: i18n.t("patterns.deleteNamed", { name: "Layette" }) })
    .click();
  await expect
    .element(
      screen.getByRole("button", {
        name: i18n.t("patterns.deleteConfirmNamed", { name: "Layette" }),
      }),
    )
    .toBeVisible();
});
