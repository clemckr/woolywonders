import { createFileRoute, notFound } from "@tanstack/react-router";
import { PatternId } from "@woolywonders/core";
import { Option, Predicate, Schema } from "effect";

import { PatternNotFoundPage } from "#/features/patterns/components/pattern-editor.tsx";
import {
  PatternsPageError,
  PatternsPageSkeleton,
} from "#/features/patterns/components/patterns-page.tsx";
import { patternQueryOptions } from "#/features/patterns/hooks/use-pattern.ts";
import { DraftFocusMode } from "#/features/projects/components/focus-mode.tsx";
import i18n, { pageTitle } from "#/lib/i18n.ts";

const decodeId = Schema.decodeUnknownOption(PatternId);

export const Route = createFileRoute("/_authenticated/patterns_/$patternId_/focus")({
  // Fetched anew each time, so the Steps followed are the ones saved.
  loader: async ({ context: { queryClient }, params }) => {
    const id = decodeId(params.patternId);
    if (Option.isNone(id)) throw notFound();
    try {
      await queryClient.fetchQuery(patternQueryOptions(id.value));
    } catch (error) {
      throw Predicate.isTagged(error, "PatternNotFound") ? notFound() : error;
    }
    return id.value;
  },
  head: ({ match: { context }, loaderData }) => {
    const name =
      loaderData &&
      context.queryClient.getQueryData(patternQueryOptions(loaderData).queryKey)?.name.trim();
    return pageTitle(name || i18n.t("patterns.untitled"));
  },
  pendingComponent: PatternsPageSkeleton,
  pendingMs: 300,
  pendingMinMs: 300,
  errorComponent: PatternsPageError,
  notFoundComponent: PatternNotFoundPage,
  component: function DraftFocus() {
    return <DraftFocusMode patternId={Route.useLoaderData()} />;
  },
});
