import type { Progress } from "@woolywonders/core";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { PatternId, ProjectId, ProjectPatternId, SectionId, StepId } from "@woolywonders/core";
import { DateTime, Option } from "effect";
import { render } from "vitest-browser-react";
import { userEvent } from "vitest/browser";

import type { PatternJson } from "#/features/patterns/services/pattern-service.ts";
import type { ProjectJson } from "#/features/projects/services/project-service.ts";

import { patternQueryOptions } from "#/features/patterns/hooks/use-pattern.ts";
import { projectQueryOptions, withProgress } from "#/features/projects/hooks/use-project.ts";
import { pending } from "#/features/projects/lib/progress-outbox.ts";
import { FRESH } from "#/features/projects/lib/progress.ts";
import i18n from "#/lib/i18n.ts";
import "#/styles/tokens.css";

import { DraftFocusMode, FocusMode } from "./focus-mode.tsx";

const uuid = (n: number) => `019a1200-0000-7000-8000-00000000000${n}`;
const now = DateTime.nowUnsafe();
const pattern: PatternJson = {
  id: PatternId.make(uuid(0)),
  kind: "written",
  name: "Bonnet",
  authorNotes: Option.none(),
  yarns: [],
  aliases: [],
  lines: [
    { kind: "section", id: SectionId.make(uuid(1)), title: "Corps", count: 1, images: [] },
    { kind: "step", id: StepId.make(uuid(2)), text: "6 sc in MR", repeat: 1 },
    { kind: "step", id: StepId.make(uuid(3)), text: "inc around", repeat: 2 },
    // Not in the grammar: followed all the same.
    { kind: "step", id: StepId.make(uuid(4)), text: "weave in the ends", repeat: 1 },
  ],
  resources: [],
  owned: true,
  shareToken: Option.none(),
  createdAt: now,
  updatedAt: now,
};
const projectId = ProjectId.make(uuid(5));
const projectPatternId = ProjectPatternId.make(uuid(6));

// Renders Focus mode on the seeded Project, whose saves all fail.
const renderFocus = async (
  progress: Progress = FRESH,
  lines = pattern.lines,
  patternKind: PatternJson["kind"] = "written",
) => {
  vi.stubGlobal("fetch", () => Promise.resolve(new Response(null, { status: 500 })));
  localStorage.clear();
  const project: ProjectJson = {
    id: projectId,
    name: "Layette",
    patterns: [
      {
        id: projectPatternId,
        patternId: pattern.id,
        patternName: "Bonnet",
        patternKind,
        progress,
        yarns: [],
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  queryClient.setQueryData(projectQueryOptions(projectId).queryKey, project);
  queryClient.setQueryData(patternQueryOptions(pattern.id).queryKey, {
    ...pattern,
    kind: patternKind,
    lines,
  });
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => <FocusMode projectId={projectId} projectPatternId={projectPatternId} />,
    }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  await i18n.changeLanguage("fr");
  const screen = await render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return Object.assign(screen, { queryClient });
};

test("follows the Pattern one Step, then one Repeat, at a time", async () => {
  const screen = await renderFocus();
  await expect
    .element(screen.getByText(i18n.t("projects.focus.step", { step: 1, steps: 3 })))
    .toBeVisible();
  await expect.element(screen.getByText("Corps")).toBeVisible();
  await expect
    .element(screen.getByText(i18n.t("patterns.editor.count", { count: 6 }), { exact: true }))
    .toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: i18n.t("projects.focus.previous") }))
    .toBeDisabled();

  await screen.getByRole("button", { name: i18n.t("projects.focus.nextStep") }).click();
  await expect
    .element(screen.getByText(i18n.t("projects.focus.step", { step: 2, steps: 3 })))
    .toBeVisible();
  await expect
    .element(screen.getByRole("status"))
    .toHaveTextContent(
      `${i18n.t("projects.focus.repeat")}1${i18n.t("projects.focus.repeatOf", { repeats: 2 })}`,
    );
  // The Stitch count and the label are those of the Repeat being worked.
  await expect
    .element(screen.getByText(i18n.t("patterns.editor.count", { count: 12 }), { exact: true }))
    .toBeVisible();
  await expect
    .element(screen.getByText(i18n.t("patterns.labels.round", { from: "2" }), { exact: true }))
    .toBeVisible();

  await screen.getByRole("button", { name: i18n.t("projects.focus.nextRepeat") }).click();
  await expect
    .element(screen.getByText(i18n.t("patterns.editor.count", { count: 24 }), { exact: true }))
    .toBeVisible();
  await expect
    .element(screen.getByText(i18n.t("patterns.labels.round", { from: "3" }), { exact: true }))
    .toBeVisible();

  // The keyboard moves too, and counts the free tally.
  await userEvent.keyboard("{ArrowLeft}");
  await expect
    .element(screen.getByText(i18n.t("patterns.editor.count", { count: 12 }), { exact: true }))
    .toBeVisible();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => void vi.useRealTimers());
  await userEvent.keyboard("++-");
  await expect
    .element(screen.getByRole("textbox", { name: i18n.t("projects.focus.tally") }))
    .toHaveValue("1");

  // A save that fails keeps the Progress on the device, and says so quietly.
  await vi.advanceTimersByTimeAsync(1000);
  vi.useRealTimers();
  await expect.element(screen.getByText(/gardée sur cet appareil/)).toBeVisible();
});

test("a Step with errors is still followed, and the last one finishes the Pattern", async () => {
  const screen = await renderFocus({ ...FRESH, stepId: Option.some(StepId.make(uuid(4))) });
  await expect.element(screen.getByText("weave in the ends")).toBeVisible();
  await expect.element(screen.getByText(/Cette étape a des erreurs/)).toBeVisible();

  await screen.getByRole("button", { name: i18n.t("projects.focus.finish") }).click();
  await expect
    .element(screen.getByText(i18n.t("projects.focus.done.title", { name: "Bonnet" })))
    .toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: i18n.t("projects.focus.done.back"), exact: true }))
    .toHaveAttribute("href", `/projects/${projectId}`);

  await screen.getByRole("button", { name: i18n.t("projects.detail.reopen") }).click();
  await expect
    .element(screen.getByText(i18n.t("projects.focus.step", { step: 3, steps: 3 })))
    .toBeVisible();
});

test("a Pattern without any Step says so instead of counting", async () => {
  const screen = await renderFocus(FRESH, []);
  await expect.element(screen.getByText(i18n.t("projects.focus.noSteps.title"))).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: i18n.t("projects.focus.noSteps.action") }))
    .toBeVisible();
});

test("a PDF Pattern reached by its address is not followed: its PDF is offered instead", async () => {
  const screen = await renderFocus(FRESH, [], "pdf");
  await expect.element(screen.getByText(i18n.t("projects.focus.noSteps.pdfTitle"))).toBeVisible();
  const open = screen.getByRole("button", {
    name: i18n.t("patterns.pdf.openNamed", { name: "Bonnet" }),
  });
  await expect.element(open).toHaveAttribute("href", `/api/patterns/${pattern.id}/file`);
  await expect.element(open).toHaveAttribute("target", "_blank");
  await expect
    .element(screen.getByRole("button", { name: i18n.t("projects.focus.done.back"), exact: true }))
    .toHaveAttribute("href", `/projects/${projectId}`);
  await expect
    .element(screen.getByRole("button", { name: i18n.t("projects.focus.nextStep") }))
    .not.toBeInTheDocument();
  // Nothing was kept to send as Progress.
  expect(pending()).toHaveLength(0);
});

test("shows a later change from another device once nothing waits here", async () => {
  const screen = await renderFocus();
  await expect
    .element(screen.getByText(i18n.t("projects.focus.step", { step: 1, steps: 3 })))
    .toBeVisible();

  // The refetch after a sync on reconnect brings the Progress another device saved later.
  const later = { ...FRESH, stepId: Option.some(StepId.make(uuid(4))), tally: 42 };
  screen.queryClient.setQueryData(projectQueryOptions(projectId).queryKey, (project) =>
    withProgress(project, { projectPatternId, progress: later }),
  );
  await expect
    .element(screen.getByText(i18n.t("projects.focus.step", { step: 3, steps: 3 })))
    .toBeVisible();
  await expect
    .element(screen.getByRole("textbox", { name: i18n.t("projects.focus.tally") }))
    .toHaveValue("42");
});

test("follows a Pattern without a Project as a draft, saving nothing", async () => {
  const sent: Array<unknown> = [];
  vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
    sent.push(input);
    return Promise.resolve(new Response(null, { status: 500 }));
  });
  localStorage.clear();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  queryClient.setQueryData(patternQueryOptions(pattern.id).queryKey, pattern);
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <DraftFocusMode patternId={pattern.id} /> }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  await i18n.changeLanguage("fr");
  const screen = await render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  await expect.element(screen.getByText(i18n.t("projects.focus.draft.note"))).toBeVisible();
  await expect
    .element(
      screen.getByRole("link", { name: i18n.t("projects.focus.draft.back", { name: "Bonnet" }) }),
    )
    .toHaveAttribute("href", `/patterns/${pattern.id}`);
  await screen.getByRole("button", { name: i18n.t("projects.focus.nextStep") }).click();
  await expect
    .element(screen.getByText(i18n.t("projects.focus.step", { step: 2, steps: 3 })))
    .toBeVisible();
  expect(pending()).toEqual([]);
  expect(sent.filter((url) => String(url).includes("/projects"))).toEqual([]);
});
