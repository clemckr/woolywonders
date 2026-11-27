import { createFileRoute, Link } from "@tanstack/react-router";
import { YarnId } from "@woolywonders/core";
import { Schema } from "effect";

import {
  DirectoryPage,
  DirectoryPageError,
  DirectoryPageSkeleton,
} from "#/features/directory/components/directory-page.tsx";
import {
  filteredYarnsQueryOptions,
  yarnsQueryOptions,
} from "#/features/directory/hooks/use-yarn.ts";
import i18n, { pageTitle } from "#/lib/i18n.ts";

export const Route = createFileRoute("/_authenticated/directory")({
  head: () => pageTitle(i18n.t("directory.title")),
  // `yarn`: open that yarn's colorways and scroll to it, e.g. after an import.
  validateSearch: Schema.toStandardSchemaV1(Schema.Struct({ yarn: Schema.optional(YarnId) })),
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(yarnsQueryOptions),
      queryClient.ensureInfiniteQueryData(filteredYarnsQueryOptions({})),
    ]),
  // Only for slow loads: fast ones render the page directly, without a flash.
  pendingComponent: DirectoryPageSkeleton,
  pendingMs: 300,
  pendingMinMs: 300,
  errorComponent: DirectoryPageError,
  component: function Directory() {
    const { yarn } = Route.useSearch();
    return <DirectoryPage focusedYarnId={yarn} importLink={<Link to="/directory/import" />} />;
  },
});
