import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "vitest-browser-react";

import { yarnsQueryOptions } from "#/features/directory/hooks/use-yarn.ts";
import i18n from "#/lib/i18n.ts";

import { DirectoryPage } from "./directory-page.tsx";

test("a failed search shows an error with a retry", async () => {
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // A non-empty directory, so the page skips its first-run empty state.
  queryClient.setQueryData(yarnsQueryOptions.queryKey, { items: [], total: 1 });
  await i18n.changeLanguage("fr");
  const screen = await render(
    <QueryClientProvider client={queryClient}>
      <DirectoryPage />
    </QueryClientProvider>,
  );
  const alert = screen.getByRole("alert");
  await expect.element(alert.getByText(i18n.t("directory.loadError.title"))).toBeVisible();
  await expect
    .element(alert.getByRole("button", { name: i18n.t("directory.loadError.retry") }))
    .toBeVisible();
});
