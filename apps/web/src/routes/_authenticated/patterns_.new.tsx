import { createFileRoute } from "@tanstack/react-router";

import { NewPattern } from "#/features/patterns/components/pattern-editor.tsx";
import i18n, { pageTitle } from "#/lib/i18n.ts";

export const Route = createFileRoute("/_authenticated/patterns_/new")({
  head: () => pageTitle(i18n.t("patterns.new")),
  component: NewPattern,
});
