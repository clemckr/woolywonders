import type { QueryClient } from "@tanstack/react-query";

import { TanStackDevtools } from "@tanstack/react-devtools";
import { FormDevtoolsPanel } from "@tanstack/react-form-devtools";
import { ReactQueryDevtoolsPanel } from "@tanstack/react-query-devtools";
import { createRootRouteWithContext, HeadContent, Outlet } from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";

import { NotFound } from "#/components/not-found.tsx";
import { Toaster } from "#/components/toast.tsx";
import { pageTitle } from "#/lib/i18n.ts";

const RootLayout = () => (
  <>
    <HeadContent />
    <Outlet />
    <Toaster />
    <TanStackDevtools
      plugins={[
        {
          name: "Router",
          render: <TanStackRouterDevtoolsPanel />,
        },
        {
          name: "Query",
          render: <ReactQueryDevtoolsPanel />,
        },
        {
          name: "Form",
          render: <FormDevtoolsPanel />,
        },
      ]}
    />
  </>
);

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => pageTitle(),
  component: RootLayout,
  notFoundComponent: NotFound,
});
