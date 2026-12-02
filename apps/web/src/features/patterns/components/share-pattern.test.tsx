import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { PatternId } from "@woolywonders/core";
import { render } from "vitest-browser-react";

import { openSharedLink } from "#/features/patterns/hooks/use-pattern.ts";
import i18n from "#/lib/i18n.ts";
import "#/styles/tokens.css";

import { PatternEditor } from "./pattern-editor.tsx";
import { ShareLinkNotFoundPage } from "./share-pattern.tsx";

const id = PatternId.make("019a1200-0000-7000-8000-000000000000");
const first = "a".repeat(32);
const second = "b".repeat(32);
const at = "2026-03-05T10:00:00.000Z";
// A Pattern as the API sends it.
const bonnet = (shareToken: string | null, owned = true) => ({
  id,
  kind: "written",
  name: "Bonnet",
  authorNotes: null,
  aliases: [],
  yarns: [],
  lines: [],
  resources: [],
  owned,
  shareToken,
  createdAt: at,
  updatedAt: at,
});

// The app's runtime keeps the `fetch` it first sees, so one stub records what is sent and
// answers what each test sets.
const sent: Array<string> = [];
let respond = (_request: string): Response => new Response(null, { status: 500 });
vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
  const { pathname } = new URL(input instanceof Request ? input.url : input, location.href);
  const request = `${init?.method ?? "GET"} ${pathname}`;
  sent.push(request);
  return respond(request);
});

const renderAt = async (path: string) => {
  sent.length = 0;
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const root = createRootRoute({ component: Outlet });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: "/", component: () => "Accueil" }),
      createRoute({ getParentRoute: () => root, path: "/patterns", component: () => "Modèles" }),
      createRoute({
        getParentRoute: () => root,
        path: "/patterns/$patternId",
        component: () => <PatternEditor id={id} />,
      }),
      // As the app's own `/shared/$token` route.
      createRoute({
        getParentRoute: () => root,
        path: "/shared/$token",
        loader: ({ params }) => openSharedLink(queryClient, params.token),
        notFoundComponent: ShareLinkNotFoundPage,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/", path] }),
  });
  await i18n.changeLanguage("fr");
  const screen = await render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return Object.assign(screen, { router, queryClient });
};

test("the owner creates the link, copies it, revokes it, and shares again with a new one", async () => {
  let token = first;
  respond = (request) => {
    if (request === `POST /api/patterns/${id}/share`) return Response.json(bonnet(token));
    if (request === `DELETE /api/patterns/${id}/share`) return new Response(null, { status: 204 });
    if (request === `GET /api/patterns/${id}`) return Response.json(bonnet(null));
    return Response.json({ notes: null });
  };
  const copy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  const screen = await renderAt(`/patterns/${id}`);
  await expect
    .element(screen.getByText(i18n.t("patterns.share.shared"), { exact: true }))
    .not.toBeInTheDocument();

  await screen.getByRole("button", { name: i18n.t("patterns.share.action") }).click();
  const dialog = screen.getByRole("dialog", {
    name: i18n.t("patterns.share.title", { name: "Bonnet" }),
  });
  await dialog.getByRole("button", { name: i18n.t("patterns.share.create") }).click();
  const link = dialog.getByLabelText(i18n.t("patterns.share.link"));
  await expect.element(link).toHaveValue(`${location.origin}/shared/${first}`);
  await expect.element(link).toHaveAttribute("readonly");
  await expect
    .element(screen.getByText(i18n.t("patterns.share.shared"), { exact: true }))
    .toBeVisible();

  await dialog.getByRole("button", { name: i18n.t("patterns.share.copy") }).click();
  await expect
    .element(dialog.getByRole("button", { name: i18n.t("patterns.share.copied") }))
    .toBeVisible();
  expect(copy).toHaveBeenCalledWith(`${location.origin}/shared/${first}`);

  // Revoking asks first; Cancel keeps the link.
  const revoke = dialog.getByRole("button", { name: i18n.t("patterns.share.revoke"), exact: true });
  await revoke.click();
  await screen.getByRole("button", { name: i18n.t("directory.form.cancel"), exact: true }).click();
  await revoke.click();
  expect(sent).not.toContain(`DELETE /api/patterns/${id}/share`);
  await screen.getByRole("button", { name: i18n.t("patterns.share.revokeConfirm") }).click();
  await expect.element(link).not.toBeInTheDocument();
  await expect
    .element(screen.getByText(i18n.t("patterns.share.shared"), { exact: true }))
    .not.toBeInTheDocument();
  expect(sent).toContain(`DELETE /api/patterns/${id}/share`);

  token = second;
  await dialog.getByRole("button", { name: i18n.t("patterns.share.create") }).click();
  await expect.element(link).toHaveValue(`${location.origin}/shared/${second}`);
});

test("a share link makes its opener a viewer and lands on the Shared Pattern, in its place", async () => {
  respond = (request) =>
    request === `POST /api/patterns/shared/${first}`
      ? Response.json(bonnet(null, false))
      : Response.json({ notes: null });
  const screen = await renderAt(`/shared/${first}`);
  await expect.element(screen.getByText(i18n.t("patterns.shared.withYou"))).toBeVisible();
  await expect.element(screen.getByRole("heading", { name: "Bonnet" })).toBeVisible();
  expect(screen.router.state.location.pathname).toBe(`/patterns/${id}`);
  // The Pattern came with the link: it is not asked for again.
  expect(sent).not.toContain(`GET /api/patterns/${id}`);
  // Back leaves the Pattern for where the visitor was, not for the link.
  screen.router.history.back();
  await expect.element(screen.getByText("Accueil")).toBeVisible();
});

test("a link that was revoked, or is not one, says it no longer works", async () => {
  respond = () => Response.json({ _tag: "ShareLinkNotFound" }, { status: 404 });
  const screen = await renderAt(`/shared/${first}`);
  await expect.element(screen.getByText(i18n.t("patterns.shareLink.notFound.title"))).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: i18n.t("patterns.notFound.back") }))
    .toHaveAttribute("href", "/patterns");
  expect(sent).toEqual([`POST /api/patterns/shared/${first}`]);
  await screen.unmount();

  const malformed = await renderAt("/shared/abc");
  await expect
    .element(malformed.getByText(i18n.t("patterns.shareLink.notFound.title")))
    .toBeVisible();
  expect(sent).toEqual([]);
});
