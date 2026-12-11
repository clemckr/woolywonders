import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import {
  PatternId,
  PatternYarnId,
  ResourceId,
  SectionId,
  StepId,
  suggestNextSteps,
} from "@woolywonders/core";
import { DateTime, Option } from "effect";
import { render } from "vitest-browser-react";
import { userEvent } from "vitest/browser";

import type { PatternJson } from "#/features/patterns/services/pattern-service.ts";

import { patternQueryOptions } from "#/features/patterns/hooks/use-pattern.ts";
import i18n from "#/lib/i18n.ts";
import "#/styles/tokens.css";

import { PatternEditor } from "./pattern-editor.tsx";

const uuid = (n: number) => `019a1200-0000-7000-8000-00000000000${n}`;
const id = PatternId.make(uuid(0));
const pattern: PatternJson = {
  id,
  kind: "written",
  name: "Bonnet",
  authorNotes: Option.none(),
  yarns: [{ id: PatternYarnId.make(uuid(4)), label: "A", weight: "medium", color: Option.none() }],
  aliases: [],
  lines: [
    { kind: "section", id: SectionId.make(uuid(1)), title: "Corps", count: 1, images: [] },
    { kind: "step", id: StepId.make(uuid(2)), text: "6 sc in MR", repeat: 1 },
    { kind: "step", id: StepId.make(uuid(3)), text: "inc around", repeat: 1 },
  ],
  resources: [],
  owned: true,
  shareToken: Option.none(),
  createdAt: DateTime.nowUnsafe(),
  updatedAt: DateTime.nowUnsafe(),
};

// The JSON bodies the editor saves. Shared by the tests, since the app's runtime keeps the
// first `fetch` it is given.
const sent: Array<{ lines: Array<{ id: string }> }> = [];

// Renders the editor on the seeded Pattern, or on the one given.
const renderEditor = async (shown = pattern) => {
  sent.length = 0;
  vi.stubGlobal("fetch", async (_: RequestInfo | URL, init?: RequestInit) => {
    sent.push(await new Response(init?.body).json());
    return new Response(null, { status: 500 });
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  queryClient.setQueryData(patternQueryOptions(id).queryKey, shown);
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <PatternEditor id={id} /> }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  await i18n.changeLanguage("fr");
  const screen = await render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return screen;
};

test("shows a Pattern with its labels and Stitch counts worked out, saved", async () => {
  const screen = await renderEditor();
  await expect.element(screen.getByLabelText(i18n.t("patterns.editor.name"))).toHaveValue("Bonnet");
  await expect
    .element(screen.getByLabelText(i18n.t("patterns.editor.section")))
    .toHaveValue("Corps");
  await expect
    .element(screen.getByRole("textbox", { name: i18n.t("patterns.editor.step", { number: "1" }) }))
    .toHaveValue("6 sc in MR");
  await expect
    .element(screen.getByText(i18n.t("patterns.labels.round", { from: "1" })))
    .toBeVisible();
  await expect
    .element(screen.getByText(i18n.t("patterns.editor.count", { count: 6 }), { exact: true }))
    .toBeVisible();
  await expect
    .element(screen.getByText(i18n.t("patterns.editor.count", { count: 12 }), { exact: true }))
    .toBeVisible();
  await expect
    .element(screen.getByText(i18n.t("patterns.editor.saved"), { exact: true }))
    .toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: i18n.t("patterns.editor.save") }))
    .toBeDisabled();
});

test("typing a Step works out its Stitch count and label", async () => {
  const screen = await renderEditor();
  await screen
    .getByRole("textbox", { name: i18n.t("patterns.editor.step", { number: "2" }) })
    .fill("(sc, inc) x 3");
  await expect
    .element(screen.getByText(i18n.t("patterns.editor.count", { count: 9 }), { exact: true }))
    .toBeVisible();
  await expect
    .element(screen.getByText(i18n.t("patterns.labels.round", { from: "2" })))
    .toBeVisible();
  await screen
    .getByRole("spinbutton", { name: i18n.t("patterns.editor.repeat", { number: "2" }) })
    .fill("2");
  await expect
    .element(screen.getByText(i18n.t("patterns.labels.roundRange", { from: "2", to: "3" })))
    .toBeVisible();
  await expect.element(screen.getByText(i18n.t("patterns.editor.unsaved"))).toBeVisible();
});

test("an invalid Step says why, and the Pattern can still be saved", async () => {
  const screen = await renderEditor();
  const step = screen.getByRole("textbox", {
    name: i18n.t("patterns.editor.step", { number: "2" }),
  });
  await step.fill("sc, foo");
  await expect.element(step).toHaveAttribute("aria-invalid", "true");
  await expect
    .element(step)
    .toHaveAccessibleDescription(/« foo » n’est ni une abréviation ni un alias\./);
  const save = screen.getByRole("button", { name: i18n.t("patterns.editor.save") });
  await expect.element(save).toBeEnabled();
  await save.click();
  await expect.poll(() => sent[0]?.lines[2]).toMatchObject({ id: uuid(3), text: "sc, foo" });
  // The stubbed API fails: the error shows and the changes stay unsaved.
  await expect.element(screen.getByRole("alert").getByText(i18n.t("errors.unknown"))).toBeVisible();
  await expect.element(save).toBeEnabled();
});

test("adding and moving Steps keeps the ids of the existing ones", async () => {
  const screen = await renderEditor();
  await screen
    .getByRole("button", {
      name: i18n.t("patterns.editor.moveUp", {
        line: i18n.t("patterns.editor.step", { number: 2 }),
      }),
    })
    .click();
  await screen
    .getByRole("button", { name: i18n.t("patterns.editor.addStep"), exact: true })
    .click();
  await expect
    .element(screen.getByRole("textbox", { name: i18n.t("patterns.editor.step", { number: "3" }) }))
    .toHaveFocus();
  await screen.getByRole("button", { name: i18n.t("patterns.editor.save") }).click();
  await expect.poll(() => sent[0]?.lines.length).toBe(4);
  const ids = sent[0].lines.map((line) => line.id);
  expect(ids.slice(0, 3)).toEqual([uuid(1), uuid(3), uuid(2)]);
  expect(ids[3]).toMatch(/^[\da-f-]{36}$/);
  expect(ids.slice(0, 3)).not.toContain(ids[3]);
});

test("Tab completes the abbreviation being typed, Tab again swaps in the next match", async () => {
  const screen = await renderEditor();
  const step = screen.getByRole("textbox", {
    name: i18n.t("patterns.editor.step", { number: "2" }),
  });
  await step.fill("h");
  // The palette explains the first match, in French.
  await expect.element(screen.getByText(/demi-bride$/)).toBeVisible();
  await userEvent.keyboard("{Tab}");
  await expect.element(step).toHaveValue("hdc ");
  await userEvent.keyboard("{Tab}");
  await expect.element(step).toHaveValue("hdc2tog ");
  await expect.element(step).toHaveFocus();
  // A Pattern Yarn completes across spaces.
  await step.fill("sc 6, change t");
  await userEvent.keyboard("{Tab}");
  await expect.element(step).toHaveValue("sc 6, change to A ");
});

const stepBox = (screen: Awaited<ReturnType<typeof renderEditor>>, number: number) =>
  screen.getByRole("textbox", { name: i18n.t("patterns.editor.step", { number }) });
const firstStep = { kind: "step" as const, id: StepId.make(uuid(2)), text: "", repeat: 1 };

test("an empty Step suggests what comes next, taken with a click or with Tab", async () => {
  const screen = await renderEditor({ ...pattern, lines: [firstStep] });
  await stepBox(screen, 1).fill("6 sc in MR");
  await userEvent.keyboard("{Enter}");
  const next = stepBox(screen, 2);
  await expect.element(next).toHaveFocus();
  const group = screen.getByText(i18n.t("patterns.palette.groups.next"), { exact: true });
  await expect.element(group).toBeVisible();
  await expect.element(screen.getByText(i18n.t("patterns.palette.suggestHint"))).toBeVisible();
  const increase = screen.getByRole("button", { name: /^\(inc\) x 6/ });
  await expect
    .element(increase.getByText(i18n.t("patterns.editor.count", { count: 12 })))
    .toBeVisible();

  await increase.click();
  await expect.element(next).toHaveValue("(inc) x 6");
  await expect.element(next).toHaveFocus();
  // They stay once the Step is written: another click swaps it.
  await expect.element(group).toBeVisible();
  await screen.getByRole("button", { name: /^6 sc/ }).click();
  await expect.element(next).toHaveValue("6 sc");

  // What core suggests there, the ones that fill the Step.
  const [first, second] = suggestNextSteps(
    {
      lines: [{ ...firstStep, text: "6 sc in MR" }, firstStep],
      aliases: [],
      yarns: ["A"],
    },
    1,
  ).filter((suggestion) => !suggestion.repeatsPrevious);
  await next.fill("");
  await expect.element(group).toBeVisible();
  await userEvent.keyboard("{Tab}");
  await expect.element(next).toHaveValue(first?.text);
  await userEvent.keyboard("{Tab}");
  await expect.element(next).toHaveValue(second?.text);
  await expect.element(next).toHaveFocus();
});

test("suggesting the Step before again raises its Repeat instead of adding a Step", async () => {
  const screen = await renderEditor();
  await stepBox(screen, 2).fill("sc around");
  await userEvent.keyboard("{Enter}");
  await expect.element(stepBox(screen, 3)).toHaveFocus();
  await screen
    .getByRole("button", {
      name: i18n.t("patterns.palette.suggestions.again", { text: "sc around", repeat: 2 }),
      exact: false,
    })
    .click();
  await expect.element(stepBox(screen, 3)).not.toBeInTheDocument();
  await expect
    .element(
      screen.getByRole("spinbutton", { name: i18n.t("patterns.editor.repeat", { number: 2 }) }),
    )
    .toHaveValue(2);
  await expect.element(stepBox(screen, 2)).toHaveFocus();
});

test("a Written Pattern can be followed, and has its Resources", async () => {
  const screen = await renderEditor();
  await expect
    .element(screen.getByRole("button", { name: i18n.t("projects.detail.follow") }))
    .toBeVisible();
  await expect
    .element(screen.getByRole("heading", { name: i18n.t("patterns.resources.title") }))
    .toBeVisible();
  await expect.element(screen.getByText(i18n.t("patterns.resources.empty"))).toBeVisible();
});

test("a PDF Pattern shows its PDF instead of Steps, and is not followed", async () => {
  const screen = await renderEditor({ ...pattern, kind: "pdf", yarns: [], lines: [] });
  const file = `/api/patterns/${id}/file`;
  // The browser's own viewer, with a link for where it shows nothing.
  await expect
    .element(screen.getByLabelText(i18n.t("patterns.pdf.frame", { name: "Bonnet" })))
    .toHaveAttribute("data", file);
  const open = screen.getByRole("link", { name: i18n.t("patterns.pdf.open") });
  await expect.element(open).toHaveAttribute("href", file);
  await expect.element(open).toHaveAttribute("target", "_blank");
  await expect.element(screen.getByText(i18n.t("patterns.pdf.hint"))).toBeVisible();

  await expect
    .element(screen.getByRole("button", { name: i18n.t("projects.detail.follow") }))
    .not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("textbox", { name: i18n.t("patterns.editor.step", { number: "1" }) }))
    .not.toBeInTheDocument();
  await expect.element(screen.getByText(i18n.t("patterns.yarns.title"))).not.toBeInTheDocument();
  await expect.element(screen.getByLabelText(i18n.t("patterns.myNotes.label"))).toBeVisible();
  await expect
    .element(screen.getByRole("heading", { name: i18n.t("patterns.resources.title") }))
    .toBeVisible();
  await expect
    .element(
      screen.getByRole("button", { name: i18n.t("patterns.deleteNamed", { name: "Bonnet" }) }),
    )
    .toBeVisible();

  // Its name and Author notes are saved with nothing else.
  await screen.getByLabelText(i18n.t("patterns.editor.name")).fill("Châle");
  await screen.getByLabelText(i18n.t("patterns.editor.authorNotes")).fill("Crochet 4 mm");
  await screen.getByRole("button", { name: i18n.t("patterns.editor.save") }).click();
  await expect
    .poll(() => sent[0])
    .toEqual({ name: "Châle", authorNotes: "Crochet 4 mm", yarns: [], aliases: [], lines: [] });
});

test("a viewer reads a Shared Pattern and changes nothing but My notes", async () => {
  const screen = await renderEditor({
    ...pattern,
    owned: false,
    authorNotes: Option.some("Crochet 4 mm"),
    aliases: [{ name: "shell", definition: "5 dc in next st" }],
    resources: [
      {
        id: ResourceId.make(uuid(5)),
        kind: "link",
        title: Option.some("Tutoriel"),
        url: "https://example.com/tuto",
      },
    ],
  });
  // Everything its owner sees.
  await expect.element(screen.getByText(i18n.t("patterns.shared.withYou"))).toBeVisible();
  await expect.element(screen.getByRole("heading", { name: "Bonnet" })).toBeVisible();
  await expect.element(screen.getByText("Crochet 4 mm")).toBeVisible();
  await expect
    .element(
      screen.getByRole("region", { name: i18n.t("patterns.yarns.title") }).getByRole("listitem"),
    )
    .toHaveTextContent("A · Moyen · Couleur libre");
  await expect
    .element(
      screen.getByRole("region", { name: i18n.t("patterns.aliases.title") }).getByRole("listitem"),
    )
    .toHaveTextContent("shell · 5 dc in next st");
  await expect.element(screen.getByText("Corps")).toBeVisible();
  await expect.element(screen.getByText("6 sc in MR")).toBeVisible();
  await expect
    .element(screen.getByText(i18n.t("patterns.labels.round", { from: "2" })))
    .toBeVisible();
  await expect
    .element(screen.getByText(i18n.t("patterns.editor.count", { count: 12 }), { exact: true }))
    .toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "Tutoriel" }))
    .toHaveAttribute("href", "https://example.com/tuto");

  // Nothing to change it with: My notes are the only field, Follow and the dismissal of an
  // error aside the only buttons.
  await expect
    .element(screen.getByRole("textbox"))
    .toHaveAccessibleName(i18n.t("patterns.myNotes.label"));
  await expect.element(screen.getByRole("spinbutton")).not.toBeInTheDocument();
  await expect.element(screen.getByRole("combobox")).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("button"))
    .toHaveAccessibleName(i18n.t("projects.detail.follow"));
  // Followed as a draft, outside any Project.
  await expect.element(screen.getByRole("button")).toHaveAttribute("href", `/patterns/${id}/focus`);
});

test("a viewer reads the PDF of a Shared PDF Pattern", async () => {
  const screen = await renderEditor({
    ...pattern,
    owned: false,
    kind: "pdf",
    yarns: [],
    lines: [],
  });
  await expect
    .element(screen.getByLabelText(i18n.t("patterns.pdf.frame", { name: "Bonnet" })))
    .toHaveAttribute("data", `/api/patterns/${id}/file`);
  await expect.element(screen.getByLabelText(i18n.t("patterns.myNotes.label"))).toBeVisible();
  await expect.element(screen.getByRole("button")).not.toBeInTheDocument();
});
