import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import i18n from "#/lib/i18n.ts";
import "#/styles/tokens.css";

import { Route } from "./_authenticated.tsx";

const renderAt = async (path: string) => {
  const rootRoute = createRootRoute({ component: Route.options.component! });
  const routeTree = rootRoute.addChildren(
    ["/directory", "/stash", "/wishlist", "/patterns", "/projects", "/account"].map((p) =>
      createRoute({ getParentRoute: () => rootRoute, path: p }),
    ),
  );
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await i18n.changeLanguage("fr");
  const queryClient = new QueryClient();
  queryClient.setQueryData(["auth", "session"], {
    id: "u1",
    email: "ada@example.com",
    name: "Ada",
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
};

test("desktop: sidebar marks the section and the current view", async () => {
  await page.viewport(1440, 900);
  const screen = await renderAt("/stash");
  const views = screen.getByRole("navigation", { name: "Vues de mes laines" });
  await expect
    .element(views.getByRole("link", { name: "Stock" }))
    .toHaveAttribute("aria-current", "page");
  await expect
    .element(views.getByRole("link", { name: "Répertoire" }))
    .not.toHaveAttribute("aria-current");
  // Section link points at /directory but stays current on /stash.
  await expect
    .element(
      screen.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Laines" }),
    )
    .toHaveAttribute("aria-current", "page");
  expect(screen.container.querySelector('[role="tablist"]')).not.toBeVisible();
});

test("mobile: views become tabs that navigate", async () => {
  await page.viewport(390, 844);
  const screen = await renderAt("/directory");
  await expect
    .element(screen.getByRole("tab", { name: "Répertoire" }))
    .toHaveAttribute("aria-selected", "true");
  await screen.getByRole("tab", { name: "Wishlist" }).click();
  await expect
    .element(screen.getByRole("tab", { name: "Wishlist" }))
    .toHaveAttribute("aria-selected", "true");
});

test("Patterns is a section of its own", async () => {
  await page.viewport(1440, 900);
  const screen = await renderAt("/patterns");
  const sections = screen.getByRole("navigation", { name: "Sections" });
  await expect
    .element(sections.getByRole("link", { name: "Modèles" }).first())
    .toHaveAttribute("aria-current", "page");
  await expect
    .element(sections.getByRole("link", { name: "Laines" }))
    .not.toHaveAttribute("aria-current");
  await expect
    .element(screen.getByRole("navigation", { name: "Vues de mes modèles" }))
    .not.toBeInTheDocument();
  await expect.element(screen.getByRole("heading", { name: "Mes modèles" })).toBeVisible();
});

test("Projects is a section of its own", async () => {
  await page.viewport(1440, 900);
  const screen = await renderAt("/projects");
  await expect
    .element(
      screen
        .getByRole("navigation", { name: "Sections" })
        .getByRole("link", { name: "Projets" })
        .first(),
    )
    .toHaveAttribute("aria-current", "page");
  await expect.element(screen.getByRole("heading", { name: "Mes projets" })).toBeVisible();
});

test("desktop: the account menu offers language, theme and sign out", async () => {
  await page.viewport(1440, 900);
  const screen = await renderAt("/stash");
  await screen.getByRole("button", { name: "Menu du compte" }).click();
  await expect.element(screen.getByRole("radio", { name: "English" })).toBeVisible();
  await expect.element(screen.getByRole("radio", { name: "Soir" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Se déconnecter" })).toBeVisible();
});
