import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { Theme } from "#/lib/theme.ts";

import { Button } from "#/components/button.tsx";
import { useAuth } from "#/core/auth/use-auth.ts";
import { setLanguage } from "#/lib/i18n.ts";
import { getTheme, setTheme } from "#/lib/theme.ts";

import styles from "./account-panel.module.css";

const LANGUAGES = [
  { value: "fr", label: "Français" },
  { value: "en", label: "English" },
];

const THEMES = [
  ["auto", "nav.themeAuto"],
  ["light", "nav.themeLight"],
  ["dark", "nav.themeDark"],
] satisfies ReadonlyArray<readonly [Theme, `nav.theme${string}`]>;

/** Who is signed in, language, theme, sign out. Lives in a popover (rail, sidebar) or on /account (mobile). */
export const AccountPanel = () => {
  const { t, i18n } = useTranslation();
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [theme, setCurrentTheme] = useState(getTheme);

  return (
    <div className={styles.panel}>
      <p className={styles.email}>{user?.email}</p>

      <RadioGroup
        className={styles.group}
        aria-label={t("nav.language")}
        value={i18n.resolvedLanguage}
        onValueChange={(lng) => setLanguage(lng)}
      >
        <span className={styles.legend} aria-hidden="true">
          {t("nav.language")}
        </span>
        <div className={styles.segments}>
          {LANGUAGES.map(({ value, label }) => (
            <Radio.Root key={value} value={value} className={styles.segment}>
              {label}
            </Radio.Root>
          ))}
        </div>
      </RadioGroup>

      <RadioGroup
        className={styles.group}
        aria-label={t("nav.theme")}
        value={theme}
        onValueChange={(next) => {
          setTheme(next);
          setCurrentTheme(next);
        }}
      >
        <span className={styles.legend} aria-hidden="true">
          {t("nav.theme")}
        </span>
        <div className={styles.segments}>
          {THEMES.map(([value, label]) => (
            <Radio.Root key={value} value={value} className={styles.segment}>
              {t(label)}
            </Radio.Root>
          ))}
        </div>
      </RadioGroup>

      <Button
        variant="quiet"
        icon="deconnexion"
        className={styles.signOut}
        disabled={signOut.isPending}
        onClick={() =>
          signOut.mutate(undefined, { onSuccess: () => void navigate({ to: "/login" }) })
        }
      >
        {t("nav.signOut")}
      </Button>
    </div>
  );
};
