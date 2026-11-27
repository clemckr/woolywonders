import { QueryClient, QueryClientProvider, useSuspenseQuery } from "@tanstack/react-query";
import { MAX_FILE_SIZE_BYTES, PatternId, ResourceId } from "@woolywonders/core";
import { DateTime, Option } from "effect";
import { render } from "vitest-browser-react";
import { userEvent } from "vitest/browser";

import type { PatternJson } from "#/features/patterns/services/pattern-service.ts";

import { patternQueryOptions } from "#/features/patterns/hooks/use-pattern.ts";
import i18n from "#/lib/i18n.ts";
import "#/styles/tokens.css";

import { Resources } from "./resources.tsx";

const uuid = (n: number) => `019a1200-0000-7000-8000-00000000000${n}`;
const id = PatternId.make(uuid(0));
const video = ResourceId.make(uuid(1));
const chart = ResourceId.make(uuid(2));
const pattern: PatternJson = {
  id,
  kind: "written",
  name: "Bonnet",
  authorNotes: Option.none(),
  yarns: [],
  aliases: [],
  lines: [],
  resources: [
    // Untitled: goes by its site.
    { id: video, kind: "link", title: Option.none(), url: "https://www.youtube.com/watch?v=abc" },
    { id: chart, kind: "file", title: Option.some("Diagramme"), contentType: "application/pdf" },
  ],
  owned: true,
  shareToken: Option.none(),
  createdAt: DateTime.nowUnsafe(),
  updatedAt: DateTime.nowUnsafe(),
};

// The app's runtime keeps the `fetch` it first sees, so one stub records what is sent and
// answers what each test sets.
const sent: Array<{ method: string; path: string; body: unknown }> = [];
let respond = (): Response => new Response(null, { status: 500 });
vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
  const body = init?.body;
  sent.push({
    method: init?.method ?? "GET",
    path: new URL(input instanceof Request ? input.url : input, location.href).pathname,
    body: body instanceof FormData ? body : await new Response(body).json().catch(() => undefined),
  });
  return respond();
});
const answer = (status: number, body?: unknown) => {
  respond = () =>
    body === undefined ? new Response(null, { status }) : Response.json(body, { status });
};

const Host = () => <Resources pattern={useSuspenseQuery(patternQueryOptions(id)).data} />;

const renderResources = async (resources = pattern.resources) => {
  sent.length = 0;
  answer(500);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  queryClient.setQueryData(patternQueryOptions(id).queryKey, { ...pattern, resources });
  await i18n.changeLanguage("fr");
  const screen = await render(
    <QueryClientProvider client={queryClient}>
      <Host />
    </QueryClientProvider>,
  );
  // Picks a file in the hidden input, as the browser's file chooser would.
  const pick = (file: File) => {
    const input = screen.container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("no file input");
    const data = new DataTransfer();
    data.items.add(file);
    input.files = data.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  };
  return Object.assign(screen, { pick });
};

test("lists the Resources in order, each opening in a new tab", async () => {
  const screen = await renderResources();
  const rows = screen.getByRole("listitem");
  await expect
    .element(rows.nth(0).getByText(i18n.t("patterns.resources.kinds.link"), { exact: true }))
    .toBeVisible();
  await expect
    .element(rows.nth(1).getByText(i18n.t("patterns.resources.kinds.pdf"), { exact: true }))
    .toBeVisible();

  const link = screen.getByRole("link", { name: "www.youtube.com" });
  await expect.element(link).toHaveAttribute("href", "https://www.youtube.com/watch?v=abc");
  await expect.element(link).toHaveAttribute("target", "_blank");
  await expect.element(link).toHaveAttribute("rel", "noopener noreferrer");
  // A file is served by the API, to its owner only.
  const file = rows.nth(1).getByRole("link", { name: "Diagramme" });
  await expect.element(file).toHaveAttribute("href", `/api/patterns/${id}/resources/${chart}/file`);
  await expect.element(file).toHaveAttribute("target", "_blank");
});

test("adds a link, refusing anything but an http or https address", async () => {
  const screen = await renderResources();
  const url = screen.getByLabelText(i18n.t("patterns.resources.url"));
  const add = screen.getByRole("button", { name: i18n.t("patterns.resources.addLink") });

  await url.fill("javascript:alert(1)");
  await add.click();
  await expect.element(url).toHaveAttribute("aria-invalid", "true");
  await expect
    .element(screen.getByText(/Elle doit commencer par http:\/\/ ou https:\/\//))
    .toBeVisible();
  expect(sent).toHaveLength(0);

  const added = { id: uuid(3), kind: "link", title: "Tuto", url: "https://example.com/tuto" };
  answer(201, added);
  await url.fill(" https://example.com/tuto ");
  await screen.getByLabelText(i18n.t("patterns.resources.linkTitle")).fill("Tuto");
  await add.click();
  await expect
    .element(screen.getByRole("link", { name: "Tuto" }))
    .toHaveAttribute("href", "https://example.com/tuto");
  expect(sent).toEqual([
    {
      method: "POST",
      path: `/api/patterns/${id}/resources/link`,
      body: { url: "https://example.com/tuto", title: "Tuto" },
    },
  ]);
  // Ready for the next one.
  await expect.element(url).toHaveValue("");
});

test("adds a file, and says what is wrong and the way out when it is refused", async () => {
  const screen = await renderResources();
  const alert = screen.getByRole("alert");

  // Over the limit: refused before it is sent.
  screen.pick(new File([new Uint8Array(MAX_FILE_SIZE_BYTES + 1)], "gros.pdf"));
  await expect.element(alert).toHaveTextContent(i18n.t("errors.FileTooLarge", { max: "20" }));
  expect(sent).toHaveLength(0);

  const photo = new File([new Uint8Array(4)], "photo.png", { type: "image/png" });
  answer(422, { _tag: "InvalidFile", expected: ["application/pdf", "image/jpeg"] });
  screen.pick(photo);
  await expect.element(alert).toHaveTextContent(i18n.t("errors.InvalidFile"));

  answer(409, { _tag: "StorageQuotaExceeded", limit: 100 });
  screen.pick(photo);
  await expect
    .element(alert)
    .toHaveTextContent(i18n.t("errors.FileQuotaExceeded", { limit: "100" }));

  answer(409, { _tag: "ResourceLimitReached", limit: 50 });
  screen.pick(photo);
  await expect
    .element(alert)
    .toHaveTextContent(i18n.t("errors.ResourceLimitReached", { limit: "50" }));

  // The server names it after the file: no title is sent.
  sent.length = 0;
  answer(201, { id: uuid(3), kind: "file", title: "photo.png", contentType: "image/png" });
  screen.pick(photo);
  await expect
    .element(screen.getByRole("link", { name: "photo.png" }))
    .toHaveAttribute("href", `/api/patterns/${id}/resources/${uuid(3)}/file`);
  await expect.element(alert).not.toBeInTheDocument();
  expect(sent[0]).toMatchObject({ method: "POST", path: `/api/patterns/${id}/resources/file` });
  const body = sent[0]?.body;
  expect(body instanceof FormData && [...body.keys()]).toEqual(["file"]);
});

test("renames a Resource", async () => {
  const screen = await renderResources();
  await screen
    .getByRole("button", { name: i18n.t("patterns.resources.renameNamed", { name: "Diagramme" }) })
    .click();
  const title = screen.getByRole("textbox", {
    name: i18n.t("patterns.resources.titleOf", { name: "Diagramme" }),
  });
  await expect.element(title).toHaveFocus();
  answer(200, { id: chart, kind: "file", title: "Grille", contentType: "application/pdf" });
  await title.fill("Grille");
  await userEvent.keyboard("{Enter}");
  await expect.element(screen.getByRole("link", { name: "Grille" })).toBeVisible();
  expect(sent).toEqual([
    {
      method: "PATCH",
      path: `/api/patterns/${id}/resources/${chart}`,
      body: { title: "Grille" },
    },
  ]);
});

test("moves a Resource with buttons", async () => {
  const screen = await renderResources();
  await expect
    .element(
      screen.getByRole("button", {
        name: i18n.t("patterns.editor.moveUp", { line: "www.youtube.com" }),
      }),
    )
    .toBeDisabled();
  const [first, second] = pattern.resources;
  answer(200, [
    { id: chart, kind: "file", title: "Diagramme", contentType: "application/pdf" },
    { id: video, kind: "link", title: null, url: "https://www.youtube.com/watch?v=abc" },
  ]);
  await screen
    .getByRole("button", { name: i18n.t("patterns.editor.moveDown", { line: "www.youtube.com" }) })
    .click();
  const rows = screen.getByRole("listitem");
  await expect.element(rows.nth(0).getByRole("link", { name: "Diagramme" })).toBeVisible();
  await expect.element(rows.nth(1).getByRole("link", { name: "www.youtube.com" })).toBeVisible();
  expect(sent).toEqual([
    {
      method: "PUT",
      path: `/api/patterns/${id}/resources/order`,
      body: { ids: [second?.id, first?.id] },
    },
  ]);
});

test("deletes a Resource on a second click", async () => {
  const screen = await renderResources();
  await screen
    .getByRole("button", { name: i18n.t("patterns.deleteNamed", { name: "Diagramme" }) })
    .click();
  await expect.element(screen.getByText(/Cette ressource sera supprimée/)).toBeVisible();
  expect(sent).toHaveLength(0);
  answer(204);
  await screen
    .getByRole("button", { name: i18n.t("patterns.deleteConfirmNamed", { name: "Diagramme" }) })
    .click();
  await expect.element(screen.getByRole("link", { name: "Diagramme" })).not.toBeInTheDocument();
  await expect.element(screen.getByRole("link", { name: "www.youtube.com" })).toBeVisible();
  expect(sent).toEqual([
    { method: "DELETE", path: `/api/patterns/${id}/resources/${chart}`, body: undefined },
  ]);
});
