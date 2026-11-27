// oxlint-disable import/no-unassigned-import
import "@/lib/i18n.ts";
import "@/lib/theme.ts";
import "@/styles/tokens.css";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { syncProgress } from "@/features/projects/lib/progress-outbox.ts";
import { queryClient } from "@/lib/query-client.ts";
import { router } from "@/lib/router.ts";

// Offline mode: the service worker keeps the app and what was last seen; Progress changed
// offline is sent once the connection is back. Not in dev, where it would cache Vite's modules.
if (import.meta.env.PROD && "serviceWorker" in navigator)
  void navigator.serviceWorker.register("/sw.js");
syncProgress(queryClient);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
