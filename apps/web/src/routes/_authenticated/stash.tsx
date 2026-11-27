import { createFileRoute } from "@tanstack/react-router";
import { Schema } from "effect";

import { yarnsQueryOptions } from "#/features/directory/hooks/use-yarn.ts";
import {
  StashPage,
  StashPageError,
  StashPageSkeleton,
} from "#/features/stash/components/stash-page.tsx";
import { skeinsQueryOptions, StashSearch } from "#/features/stash/hooks/use-skein.ts";
import i18n, { pageTitle } from "#/lib/i18n.ts";

export const Route = createFileRoute("/_authenticated/stash")({
  head: () => pageTitle(i18n.t("stash.title")),
  validateSearch: Schema.toStandardSchemaV1(StashSearch),
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(skeinsQueryOptions),
      queryClient.ensureQueryData(yarnsQueryOptions),
    ]),
  // Only for slow loads: fast ones render the page directly, without a flash.
  pendingComponent: StashPageSkeleton,
  pendingMs: 300,
  pendingMinMs: 300,
  errorComponent: StashPageError,
  component: function Stash() {
    return <StashPage search={Route.useSearch()} />;
  },
});
