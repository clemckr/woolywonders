import { QueryClient } from "@tanstack/react-query";

// Offline, a query still asks once: the service worker answers with what it last saw.
export const queryClient = new QueryClient({
  defaultOptions: { queries: { networkMode: "offlineFirst" } },
});
