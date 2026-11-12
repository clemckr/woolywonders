import type { ReactNode } from "react";

import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { Button } from "#/components/button.tsx";
import { Field } from "#/components/field.tsx";
import { Icon } from "#/components/icon.tsx";
import { Mascot } from "#/components/mascot.tsx";
import { Progress } from "#/components/progress.tsx";

import styles from "./auth.module.css";

// better-auth's default `minPasswordLength`.
export const MIN_PASSWORD_LENGTH = 8;

/** Mobile header: `children` (a back link) or the wordmark, then the three section tabs. */
export const AuthTopBar = ({ children }: { children?: ReactNode }) => {
  const { t } = useTranslation();
  return (
    <div className={styles.topBar}>
      {children ?? <p className={styles.wordmark}>{t("auth.brand")}</p>}
      <div className={styles.tabs} aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </div>
  );
};

export const AuthHeader = ({
  title,
  subtitle,
  mascot,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Pelote next to the title, on mobile only: the cover already shows it on desktop. */
  mascot?: ReactNode;
}) => (
  <header className={styles.header}>
    <div>
      <h1 className={styles.title}>{title}</h1>
      {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
    </div>
    {mascot}
  </header>
);

export const GoogleButton = ({
  onClick,
  disabled,
}: {
  onClick: () => void;
  disabled?: boolean;
}) => {
  const { t } = useTranslation();
  return (
    <>
      <button type="button" className={styles.social} onClick={onClick} disabled={disabled}>
        <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
          <path
            fill="#EA4335"
            d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
          />
          <path
            fill="#4285F4"
            d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
          />
          <path
            fill="#FBBC05"
            d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
          />
          <path
            fill="#34A853"
            d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
          />
        </svg>
        {t("auth.google")}
      </button>
      <div className={styles.divider}>{t("auth.orEmail")}</div>
    </>
  );
};

export const AuthAlert = ({
  tone = "danger",
  children,
}: {
  tone?: "danger" | "success";
  children: ReactNode;
}) => (
  <div className={styles.alert} data-tone={tone} role={tone === "danger" ? "alert" : "status"}>
    <Icon name={tone === "danger" ? "erreur" : "check"} size={20} />
    <p>{children}</p>
  </div>
);

const ERROR_CODES = [
  "INVALID_EMAIL_OR_PASSWORD",
  "EMAIL_NOT_VERIFIED",
  "PASSWORD_TOO_SHORT",
  "INVALID_TOKEN",
  "TOKEN_EXPIRED",
] as const;

/** A better-auth error code (from a response or an `?error=` redirect), in words. */
export const AuthErrorAlert = ({ code }: { code: string | undefined }) => (
  <AuthAlert>
    <Trans
      i18nKey={`auth.errors.${ERROR_CODES.find((known) => known === code) ?? "unknown"}`}
      components={{ strong: <strong />, forgot: <Link to="/forgot-password" /> }}
    />
  </AuthAlert>
);

/** Password field for a new password, with its length drawn on the fil. */
export const NewPasswordField = ({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) => {
  const { t } = useTranslation();
  const count = value.length;
  return (
    <div className={styles.stack}>
      <Field
        label={label}
        name="password"
        type="password"
        autoComplete="new-password"
        required
        minLength={MIN_PASSWORD_LENGTH}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        hint={t("auth.passwordHint")}
      />
      <Progress
        value={Math.min(count, MIN_PASSWORD_LENGTH) / MIN_PASSWORD_LENGTH}
        label={t("auth.passwordLength")}
        valueText={
          count >= MIN_PASSWORD_LENGTH
            ? t("auth.passwordOk", { count })
            : t("auth.passwordShort", { count, min: MIN_PASSWORD_LENGTH })
        }
      />
    </div>
  );
};

const RESEND_DELAY = 60;

/** Shown once a link left by email: lets the user resend it after a delay, or fix the address. */
export const CheckEmail = ({
  kind,
  email,
  onResend,
  onFix,
  error,
}: {
  kind: "verify" | "reset";
  email: string;
  onResend: () => void;
  onFix: () => void;
  error: { code?: string | undefined } | null;
}) => {
  const { t } = useTranslation();
  const [left, setLeft] = useState(RESEND_DELAY);
  useEffect(() => {
    if (left <= 0) return;
    const timer = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(timer);
  }, [left]);

  return (
    <>
      <AuthTopBar>
        <button type="button" className={styles.back} onClick={onFix} aria-label={t("auth.back")}>
          <Icon name="chevron-gauche" />
        </button>
      </AuthTopBar>
      <div className={styles.body}>
        <Mascot
          mood="idle"
          size={112}
          label={t("auth.mascotWaiting")}
          className={styles.mobileOnly}
        />
        <header className={styles.stack}>
          <h1 className={styles.title}>{t("auth.checkEmail.title")}</h1>
          <p className={styles.subtitle}>
            <Trans
              i18nKey={`auth.checkEmail.${kind}`}
              values={{ email }}
              components={{ email: <strong className={styles.emphasis} /> }}
            />
          </p>
          <p className={styles.note}>{t("auth.checkEmail.spam")}</p>
        </header>
        {error && <AuthErrorAlert code={error.code} />}
        <div className={styles.stack}>
          <Button
            className={styles.full}
            disabled={left > 0}
            onClick={() => {
              onResend();
              setLeft(RESEND_DELAY);
            }}
          >
            {t("auth.checkEmail.resend")}
          </Button>
          <p className={`${styles.note} ${styles.countdown}`} aria-live="polite">
            {left > 0 && (
              <Trans
                i18nKey="auth.checkEmail.wait"
                values={{ clock: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` }}
                components={{ clock: <span /> }}
              />
            )}
          </p>
        </div>
      </div>
      <p className={styles.footer}>
        <Trans
          i18nKey="auth.checkEmail.wrongAddress"
          components={{
            // oxlint-disable-next-line jsx-a11y/control-has-associated-label -- Trans fills in its text
            fix: <button type="button" className={styles.linkButton} onClick={onFix} />,
          }}
        />
      </p>
    </>
  );
};

export { styles as authStyles };
