import { createFileRoute } from "@tanstack/react-router";

import {
  PatternsPageError,
  PatternsPageSkeleton,
} from "#/features/patterns/components/patterns-page.tsx";
import { ShareLinkNotFoundPage } from "#/features/patterns/components/share-pattern.tsx";
import { openSharedLink } from "#/features/patterns/hooks/use-pattern.ts";

export const Route = createFileRoute("/_authenticated/shared/$token")({
  // Opening the link makes the signed-in user a viewer, then goes to the Shared Pattern. Never
  // preloaded: nothing in the app links to it.
  loader: ({ context: { queryClient }, params }) => openSharedLink(queryClient, params.token),
  pendingComponent: PatternsPageSkeleton,
  pendingMs: 300,
  pendingMinMs: 300,
  errorComponent: PatternsPageError,
  notFoundComponent: ShareLinkNotFoundPage,
});
