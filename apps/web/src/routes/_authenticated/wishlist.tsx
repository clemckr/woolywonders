import { createFileRoute } from "@tanstack/react-router";
import { Schema } from "effect";

import { yarnsQueryOptions } from "#/features/directory/hooks/use-yarn.ts";
import {
  WishlistPage,
  WishlistPageError,
  WishlistPageSkeleton,
} from "#/features/wishlist/components/wishlist-page.tsx";
import { WishlistSearch, wishesQueryOptions } from "#/features/wishlist/hooks/use-wish.ts";
import i18n, { pageTitle } from "#/lib/i18n.ts";

export const Route = createFileRoute("/_authenticated/wishlist")({
  head: () => pageTitle(i18n.t("wishlist.title")),
  validateSearch: Schema.toStandardSchemaV1(WishlistSearch),
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(wishesQueryOptions),
      queryClient.ensureQueryData(yarnsQueryOptions),
    ]),
  // Only for slow loads: fast ones render the page directly, without a flash.
  pendingComponent: WishlistPageSkeleton,
  pendingMs: 300,
  pendingMinMs: 300,
  errorComponent: WishlistPageError,
  component: function Wishlist() {
    return <WishlistPage search={Route.useSearch()} />;
  },
});
