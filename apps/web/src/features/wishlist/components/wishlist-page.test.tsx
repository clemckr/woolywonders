import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "vitest-browser-react";

import { yarnsQueryOptions } from "#/features/directory/hooks/use-yarn.ts";
import { wishesQueryOptions } from "#/features/wishlist/hooks/use-wish.ts";
import i18n from "#/lib/i18n.ts";

import { WishlistPage } from "./wishlist-page.tsx";

test("an empty wishlist invites adding a first wish, opening the colorway picker", async () => {
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(wishesQueryOptions.queryKey, []);
  queryClient.setQueryData(yarnsQueryOptions.queryKey, { items: [], total: 0 });
  await i18n.changeLanguage("fr");
  const screen = await render(
    <QueryClientProvider client={queryClient}>
      <WishlistPage search={{}} />
    </QueryClientProvider>,
  );
  await expect.element(screen.getByText("Aucun Souhait")).toBeVisible();
  await screen.getByRole("button", { name: "Ajouter un souhait" }).click();
  await expect.element(screen.getByText("Étape 1 sur 2 · Choisis le Coloris")).toBeVisible();
});
