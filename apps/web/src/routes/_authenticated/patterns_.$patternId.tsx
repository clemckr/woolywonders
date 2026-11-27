import { createFileRoute, notFound } from "@tanstack/react-router";
import { PatternId } from "@woolywonders/core";
import { Option, Predicate, Schema } from "effect";

import {
  PatternEditor,
  PatternNotFoundPage,
} from "#/features/patterns/components/pattern-editor.tsx";
import {
  PatternsPageError,
  PatternsPageSkeleton,
} from "#/features/patterns/components/patterns-page.tsx";
import { patternQueryOptions } from "#/features/patterns/hooks/use-pattern.ts";
import i18n, { pageTitle } from "#/lib/i18n.ts";

const decodeId = Schema.decodeUnknownOption(PatternId);

export const Route = createFileRoute("/_authenticated/patterns_/$patternId")({
  // An id that is not one, or that is not a Pattern of the user's, is not found.
  loader: async ({ context: { queryClient }, params }) => {
    const id = decodeId(params.patternId);
    if (Option.isNone(id)) throw notFound();
    try {
      await queryClient.ensureQueryData(patternQueryOptions(id.value));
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
  component: function Pattern() {
    return <PatternEditor id={Route.useLoaderData()} />;
  },
});
