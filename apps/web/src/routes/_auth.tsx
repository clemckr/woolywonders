import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { Schema } from "effect";
import { useTranslation } from "react-i18next";

import { Mascot } from "#/components/mascot.tsx";
import { Fil } from "#/components/progress.tsx";
import { authStyles as styles } from "#/core/auth/auth-ui.tsx";
import { returnPath } from "#/core/auth/return-path.ts";
import { sessionQueryOptions } from "#/core/auth/use-auth.ts";

// `redirect`: the page that sent a signed-out visitor here, to go back to once signed in.
const AuthSearch = Schema.Struct({ redirect: Schema.optional(Schema.String) });

/** Signed-out layout: the cover on the left (≥761px), the page on the right. */
const AuthLayout = () => {
  const { t } = useTranslation();
  return (
    <div className={styles.root}>
      <section className={styles.cover} aria-label={t("auth.brand")}>
        <div className={styles.coverTabs} aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <Mascot mood="idle" size={160} label={t("auth.mascot")} />
        <p className={styles.coverTitle}>{t("auth.brand")}</p>
        <p className={styles.coverTagline}>{t("auth.tagline")}</p>
        <div className={styles.coverFil}>
          <Fil color="var(--primary)" />
          <Fil color="var(--primary)" />
        </div>
      </section>
      <main className={styles.main}>
        <div className={styles.page}>
          <Outlet />
        </div>
      </main>
    </div>
  );
};

export const Route = createFileRoute("/_auth")({
  validateSearch: Schema.toStandardSchemaV1(AuthSearch),
  beforeLoad: async ({ context, search }) => {
    const user = await context.queryClient.query({ ...sessionQueryOptions, staleTime: "static" });
    if (user) throw redirect({ href: returnPath(search.redirect) });
  },
  component: AuthLayout,
});
