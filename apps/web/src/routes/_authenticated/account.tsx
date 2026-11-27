import { createFileRoute } from "@tanstack/react-router";

import { AccountPanel } from "#/components/account-panel.tsx";
import i18n, { pageTitle } from "#/lib/i18n.ts";

// Mobile only in practice: the rail and sidebar open the same panel from their foot.
export const Route = createFileRoute("/_authenticated/account")({
  head: () => pageTitle(i18n.t("nav.account")),
  component: AccountPanel,
});
