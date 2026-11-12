import type { QueryClient } from "@tanstack/react-query";

import { TanStackDevtools } from "@tanstack/react-devtools";
import { FormDevtoolsPanel } from "@tanstack/react-form-devtools";
import { ReactQueryDevtoolsPanel } from "@tanstack/react-query-devtools";
import { createRootRouteWithContext, Outlet } from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";

const RootLayout = () => (
  <>
    <Outlet />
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
  component: RootLayout,
});
