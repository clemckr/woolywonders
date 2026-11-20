import { createFileRoute } from "@tanstack/react-router";

import {
  PatternsPage,
  PatternsPageError,
  PatternsPageSkeleton,
} from "#/features/patterns/components/patterns-page.tsx";
import { patternsQueryOptions } from "#/features/patterns/hooks/use-pattern.ts";

export const Route = createFileRoute("/_authenticated/patterns")({
  loader: ({ context: { queryClient } }) => queryClient.ensureQueryData(patternsQueryOptions),
  // Only for slow loads: fast ones render the page directly, without a flash.
  pendingComponent: PatternsPageSkeleton,
  pendingMs: 300,
  pendingMinMs: 300,
  errorComponent: PatternsPageError,
  component: PatternsPage,
});
