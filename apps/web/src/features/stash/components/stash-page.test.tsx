import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "vitest-browser-react";

import { yarnsQueryOptions } from "#/features/directory/hooks/use-yarn.ts";
import { skeinsQueryOptions } from "#/features/stash/hooks/use-skein.ts";
import i18n from "#/lib/i18n.ts";

import { StashPage } from "./stash-page.tsx";

test("an empty stash invites adding a first skein, opening the colorway picker", async () => {
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(skeinsQueryOptions.queryKey, []);
  queryClient.setQueryData(yarnsQueryOptions.queryKey, { items: [], total: 0 });
  await i18n.changeLanguage("fr");
  const screen = await render(
    <QueryClientProvider client={queryClient}>
      <StashPage search={{}} />
    </QueryClientProvider>,
  );
  await expect.element(screen.getByText("Ton stock est vide")).toBeVisible();
  await screen.getByRole("button", { name: "Ajouter des pelotes" }).click();
  await expect.element(screen.getByText("Étape 1 sur 2 · Choisis le coloris")).toBeVisible();
});
