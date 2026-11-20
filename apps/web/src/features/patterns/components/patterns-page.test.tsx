import type { PatternSummary } from "@woolywonders/core";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { MAX_FILE_SIZE_BYTES, PatternId } from "@woolywonders/core";
import { DateTime } from "effect";
import { render } from "vitest-browser-react";

import { patternsQueryOptions } from "#/features/patterns/hooks/use-pattern.ts";
import i18n from "#/lib/i18n.ts";

import { PatternsPage } from "./patterns-page.tsx";

const id = PatternId.make("019a1200-0000-7000-8000-000000000000");
const updatedAt = DateTime.makeUnsafe("2026-03-04T10:00:00Z");
const bonnet: PatternSummary = {
  id,
  kind: "written",
  name: "Bonnet",
  owned: true,
  createdAt: updatedAt,
  updatedAt,
};

// The app's runtime keeps the `fetch` it first sees, so one stub answers what each test sets
// and counts what was sent.
let sent = 0;
let respond = (): Promise<Response> => Promise.reject(new TypeError("Failed to fetch"));
vi.stubGlobal("fetch", () => {
  sent += 1;
  return respond();
});
const answer = (status: number, body: unknown) => {
  respond = () =>
    Promise.resolve(
      body === null ? new Response(null, { status }) : Response.json(body, { status }),
    );
};

const renderPage = async (patterns: Array<PatternSummary>) => {
  sent = 0;
  respond = () => Promise.reject(new TypeError("Failed to fetch"));
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  queryClient.setQueryData(patternsQueryOptions.queryKey, patterns);
  const root = createRootRoute({ component: Outlet });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: "/", component: PatternsPage }),
      createRoute({
        getParentRoute: () => root,
        path: "/patterns/$patternId",
        component: () => "La page du Modèle",
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  await i18n.changeLanguage("fr");
  const screen = await render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  // Picks a file in the Upload's hidden input, as the browser's file chooser would.
  const pick = (file: File) => {
    const input = screen.container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("no file input");
    const data = new DataTransfer();
    data.items.add(file);
    input.files = data.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  };
  return Object.assign(screen, { router, pick });
};

const pdf = (size = 4) =>
  new File([new Uint8Array(size)], "Châle.pdf", { type: "application/pdf" });

test("an empty list invites writing a first Pattern, or the Upload of a PDF", async () => {
  const screen = await renderPage([]);
  await expect.element(screen.getByText("Aucun Modèle")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Nouveau Modèle" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Téléverser un PDF" })).toBeVisible();
});

test("each Pattern shows when it changed and links to its editor", async () => {
  const screen = await renderPage([bonnet]);
  await expect.element(screen.getByText("1 Modèle", { exact: true })).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "Bonnet" }))
    .toHaveAttribute("href", `/patterns/${id}`);
  await expect.element(screen.getByText("Modifié le 4 mars 2026")).toBeVisible();
  // Deleting takes a second click.
  await screen.getByRole("button", { name: "Supprimer Bonnet" }).click();
  await expect
    .element(screen.getByRole("button", { name: "Confirmer la suppression de Bonnet" }))
    .toBeVisible();
});

test("Written Patterns and PDF Patterns are listed together, each saying which it is", async () => {
  const chale = PatternId.make("019a1200-0000-7000-8000-000000000001");
  const screen = await renderPage([bonnet, { ...bonnet, id: chale, kind: "pdf", name: "Châle" }]);
  await expect.element(screen.getByText("2 Modèles", { exact: true })).toBeVisible();
  const rows = screen.getByRole("listitem");
  await expect.element(rows.nth(0).getByRole("link", { name: "Bonnet" })).toBeVisible();
  await expect.element(rows.nth(0).getByText("Modèle écrit")).toBeVisible();
  await expect.element(rows.nth(1).getByText("Modèle PDF")).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "Châle" }))
    .toHaveAttribute("href", `/patterns/${chale}`);
});

test("a Shared Pattern is listed as shared with the user, who cannot delete it", async () => {
  const chale = PatternId.make("019a1200-0000-7000-8000-000000000001");
  const screen = await renderPage([bonnet, { ...bonnet, id: chale, name: "Châle", owned: false }]);
  const rows = screen.getByRole("listitem");
  await expect.element(rows.nth(0).getByText("Partagé avec toi")).not.toBeInTheDocument();
  await expect.element(rows.nth(1).getByText("Partagé avec toi")).toBeVisible();
  await expect
    .element(rows.nth(1).getByRole("link", { name: "Châle" }))
    .toHaveAttribute("href", `/patterns/${chale}`);
  await expect.element(rows.nth(0).getByRole("button", { name: "Supprimer Bonnet" })).toBeVisible();
  await expect.element(rows.nth(1).getByRole("button")).not.toBeInTheDocument();
});

test("the Upload of a PDF opens the new PDF Pattern", async () => {
  const screen = await renderPage([bonnet]);
  const at = "2026-03-05T10:00:00.000Z";
  answer(201, {
    id: "019a1200-0000-7000-8000-000000000002",
    kind: "pdf",
    name: "Châle",
    authorNotes: null,
    aliases: [],
    yarns: [],
    lines: [],
    resources: [],
    owned: true,
    shareToken: null,
    createdAt: at,
    updatedAt: at,
  });
  screen.pick(pdf());
  await expect.element(screen.getByText("La page du Modèle")).toBeVisible();
  expect(screen.router.state.location.pathname).toBe(
    "/patterns/019a1200-0000-7000-8000-000000000002",
  );
});

test("a PDF over the limit is refused before it is sent, naming the limit", async () => {
  const screen = await renderPage([bonnet]);
  screen.pick(pdf(MAX_FILE_SIZE_BYTES + 1));
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent("Ce fichier dépasse 20 Mo. Compresse-le ou choisis-en un plus petit.");
  expect(sent).toBe(0);
});

test("a refused Upload says what is wrong and the way out", async () => {
  const screen = await renderPage([bonnet]);
  const alert = screen.getByRole("alert");

  // The server cut the upload short.
  answer(413, null);
  screen.pick(pdf());
  await expect
    .element(alert)
    .toHaveTextContent("Ce fichier dépasse 20 Mo. Compresse-le ou choisis-en un plus petit.");

  answer(422, { _tag: "InvalidFile", expected: ["application/pdf"] });
  screen.pick(pdf());
  await expect
    .element(alert)
    .toHaveTextContent("Ce fichier n’est pas un PDF. Choisis un fichier PDF.");

  answer(409, { _tag: "StorageQuotaExceeded", limit: 100 });
  screen.pick(pdf());
  await expect
    .element(alert)
    .toHaveTextContent(
      "Tu as atteint la limite de 100 fichiers. Supprime un PDF ou un fichier de Ressource pour en ajouter.",
    );

  answer(409, { _tag: "PatternLimitReached", limit: 1000 });
  screen.pick(pdf());
  await expect.element(alert).toHaveTextContent("Tu as atteint le nombre maximum de Modèles.");
});
