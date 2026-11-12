import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { Mascot } from "#/components/mascot.tsx";
import { Fil } from "#/components/progress.tsx";
import { authStyles as styles } from "#/core/auth/auth-ui.tsx";
import { sessionQueryOptions } from "#/core/auth/use-auth.ts";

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
  beforeLoad: async ({ context }) => {
    const user = await context.queryClient.query({ ...sessionQueryOptions, staleTime: "static" });
    if (user) throw redirect({ to: "/" });
  },
  component: AuthLayout,
});
