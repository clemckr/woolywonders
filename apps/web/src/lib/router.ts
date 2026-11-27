import { createRouter } from "@tanstack/react-router";

import i18n from "@/lib/i18n.ts";
import { routeTree } from "@/routeTree.gen.ts";

import { queryClient } from "./query-client.ts";

// Links start their route's loader on hover or focus. Query owns the cache,
// so the router doesn't keep its own copy of preloaded data.
export const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: "intent",
  defaultPreloadStaleTime: 0,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

// Tab titles come from each route's `head`, worked out on load: a new language works them out again.
i18n.on("languageChanged", () => void router.invalidate());
