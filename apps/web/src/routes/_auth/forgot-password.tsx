import type { SubmitEvent } from "react";

import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { Button } from "#/components/button.tsx";
import { Field } from "#/components/field.tsx";
import { Icon } from "#/components/icon.tsx";
import {
  AuthErrorAlert,
  AuthHeader,
  AuthTopBar,
  authStyles as styles,
  CheckEmail,
} from "#/core/auth/auth-ui.tsx";
import { useAuth } from "#/core/auth/use-auth.ts";
import i18n, { pageTitle } from "#/lib/i18n.ts";

const ForgotPasswordPage = () => {
  const { t } = useTranslation();
  const { requestPasswordReset } = useAuth();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  // The emailed link checks the token, then lands there with `?token=` (or `?error=`).
  const send = () =>
    requestPasswordReset.mutate(
      { email, redirectTo: `${window.location.origin}/reset-password` },
      { onSuccess: () => setSent(true) },
    );

  if (sent) {
    return (
      <CheckEmail
        kind="reset"
        email={email}
        onResend={send}
        onFix={() => {
          requestPasswordReset.reset();
          setSent(false);
        }}
        error={requestPasswordReset.error}
      />
    );
  }

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    send();
  };

  return (
    <>
      <AuthTopBar>
        <Link to="/login" className={styles.back} aria-label={t("auth.back")}>
          <Icon name="chevron-gauche" />
        </Link>
      </AuthTopBar>
      <div className={styles.body}>
        <AuthHeader
          title={t("auth.forgotPassword.title")}
          subtitle={t("auth.forgotPassword.subtitle")}
        />
        {requestPasswordReset.error && <AuthErrorAlert code={requestPasswordReset.error.code} />}
        <form className={styles.form} onSubmit={onSubmit}>
          <Field
            label={t("auth.email")}
            name="email"
            type="email"
            autoComplete="email"
            placeholder={t("auth.emailPlaceholder")}
            required
            value={email}
            onChange={(event) => setEmail(event.currentTarget.value)}
          />
          <Button
            variant="primary"
            type="submit"
            className={styles.full}
            disabled={requestPasswordReset.isPending}
          >
            {t("auth.forgotPassword.submit")}
          </Button>
        </form>
      </div>
      <p className={styles.footer}>
        <Trans
          i18nKey="auth.forgotPassword.remembered"
          components={{ login: <Link to="/login" /> }}
        />
      </p>
    </>
  );
};

export const Route = createFileRoute("/_auth/forgot-password")({
  head: () => pageTitle(i18n.t("auth.forgotPassword.title")),
  component: ForgotPasswordPage,
});
