import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { PatternId, ProjectId, ProjectPatternId } from "@woolywonders/core";
import { DateTime } from "effect";
import { render } from "vitest-browser-react";

import type { ProjectJson } from "#/features/projects/services/project-service.ts";

import { patternsQueryOptions } from "#/features/patterns/hooks/use-pattern.ts";
import { projectQueryOptions } from "#/features/projects/hooks/use-project.ts";
import { pending } from "#/features/projects/lib/progress-outbox.ts";
import { FRESH } from "#/features/projects/lib/progress.ts";
import i18n from "#/lib/i18n.ts";

import { ProjectDetail } from "./project-detail.tsx";

const uuid = (n: number) => `019a1200-0000-7000-8000-00000000000${n}`;
const now = DateTime.nowUnsafe();
const id = ProjectId.make(uuid(0));
const project: ProjectJson = {
  id,
  name: "Layette",
  patterns: [
    {
      id: ProjectPatternId.make(uuid(1)),
      patternId: PatternId.make(uuid(2)),
      patternName: "Châle",
      patternKind: "pdf",
      progress: FRESH,
      yarns: [],
    },
    {
      id: ProjectPatternId.make(uuid(3)),
      patternId: PatternId.make(uuid(4)),
      patternName: "Bonnet",
      patternKind: "written",
      progress: FRESH,
      yarns: [],
    },
  ],
  createdAt: now,
  updatedAt: now,
};

test("a PDF Pattern in a Project opens its PDF: it is marked done, never followed", async () => {
  const sent: Array<unknown> = [];
  vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
    if (!url.pathname.endsWith("/progress")) throw new TypeError("Failed to fetch");
    const { changedAt: _, ...progress } = await new Response(init.body).json();
    sent.push(progress);
    return Response.json(progress);
  });
  localStorage.clear();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  queryClient.setQueryData(projectQueryOptions(id).queryKey, project);
  queryClient.setQueryData(patternsQueryOptions.queryKey, []);
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <ProjectDetail id={id} /> }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  await i18n.changeLanguage("fr");
  const screen = await render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  const open = screen.getByRole("button", {
    name: i18n.t("patterns.pdf.openNamed", { name: "Châle" }),
  });
  await expect
    .element(open)
    .toHaveAttribute("href", `/api/patterns/${project.patterns[0]?.patternId}/file`);
  await expect.element(open).toHaveAttribute("target", "_blank");
  await expect.element(screen.getByText(i18n.t("patterns.pdf.hint"))).toBeVisible();
  await expect
    .element(
      screen.getByRole("button", {
        name: i18n.t("projects.detail.followNamed", { name: "Châle" }),
      }),
    )
    .not.toBeInTheDocument();

  // The Written Pattern beside it is the one to pick up next.
  await expect
    .element(
      screen.getByRole("button", {
        name: i18n.t("projects.detail.followNamed", { name: "Bonnet" }),
      }),
    )
    .toHaveAttribute("data-variant", "primary");
  await expect
    .element(
      screen.getByRole("button", {
        name: i18n.t("projects.detail.markDoneNamed", { name: "Bonnet" }),
      }),
    )
    .toBeVisible();

  // Marking it done saves a Progress with nothing but done, and it still is not followed.
  await screen
    .getByRole("button", { name: i18n.t("projects.detail.markDoneNamed", { name: "Châle" }) })
    .click();
  await expect
    .element(
      screen.getByRole("button", {
        name: i18n.t("projects.detail.reopenNamed", { name: "Châle" }),
      }),
    )
    .toBeVisible();
  await expect
    .element(screen.getByText(i18n.t("projects.detail.done"), { exact: true }))
    .toBeVisible();
  await expect
    .poll(() => sent)
    .toEqual([{ stepId: null, repeat: 1, piece: 1, tally: 0, done: true }]);
  await expect.poll(pending).toHaveLength(0);
  await expect
    .element(
      screen.getByRole("button", {
        name: i18n.t("projects.detail.followNamed", { name: "Châle" }),
      }),
    )
    .not.toBeInTheDocument();

  await screen
    .getByRole("button", { name: i18n.t("projects.detail.reopenNamed", { name: "Châle" }) })
    .click();
  await expect
    .element(
      screen.getByRole("button", {
        name: i18n.t("projects.detail.markDoneNamed", { name: "Châle" }),
      }),
    )
    .toBeVisible();
  await expect
    .poll(() => sent.at(-1))
    .toEqual({ stepId: null, repeat: 1, piece: 1, tally: 0, done: false });
});
