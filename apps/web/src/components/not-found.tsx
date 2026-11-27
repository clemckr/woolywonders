import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { Button } from "#/components/button.tsx";
import { Mascot } from "#/components/mascot.tsx";

import styles from "./not-found.module.css";

/** Any unknown URL: Pelote rolls in as the zero of 404. */
export const NotFound = () => {
  const { t } = useTranslation();
  return (
    <main className={styles.page}>
      <div className={styles.content}>
        <p className={styles.code} aria-hidden="true">
          <span>4</span>
          <Mascot
            mood="reflexion"
            size={172}
            label={t("notFound.mascot")}
            className={styles.zero}
          />
          <span>4</span>
        </p>
        <h1 className={styles.title}>{t("notFound.title")}</h1>
        <p className={styles.text}>{t("notFound.text")}</p>
        <Button variant="primary" size="lg" render={<Link to="/" />} nativeButton={false}>
          {t("notFound.home")}
        </Button>
      </div>
    </main>
  );
};
