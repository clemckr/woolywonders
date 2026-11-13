import { createFileRoute } from "@tanstack/react-router";
import { CatalogId, CatalogYarnId } from "@woolywonders/core";
import { Schema } from "effect";

import { ImportPage } from "#/features/catalog/components/import-page.tsx";
import { catalogsQueryOptions } from "#/features/catalog/hooks/use-catalog.ts";

// Each step is a history entry: `step` 1–4, `catalog` and `yarn` what was picked.
export const Route = createFileRoute("/_authenticated/directory_/import")({
  validateSearch: Schema.toStandardSchemaV1(
    Schema.Struct({
      step: Schema.optional(Schema.Literals([1, 2, 3, 4])),
      catalog: Schema.optional(CatalogId),
      yarn: Schema.optional(CatalogYarnId),
    }),
  ),
  loader: ({ context: { queryClient } }) => queryClient.ensureQueryData(catalogsQueryOptions),
  component: function Import() {
    return <ImportPage search={Route.useSearch()} />;
  },
});
