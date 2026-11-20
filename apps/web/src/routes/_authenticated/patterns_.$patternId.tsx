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
  pendingComponent: PatternsPageSkeleton,
  pendingMs: 300,
  pendingMinMs: 300,
  errorComponent: PatternsPageError,
  notFoundComponent: PatternNotFoundPage,
  component: function Pattern() {
    return <PatternEditor id={Route.useLoaderData()} />;
  },
});
