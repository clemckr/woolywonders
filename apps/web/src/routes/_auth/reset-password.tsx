import type { SubmitEvent } from "react";

import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Schema } from "effect";
import { useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { Button } from "#/components/button.tsx";
import { Field } from "#/components/field.tsx";
import {
  AuthErrorAlert,
  AuthHeader,
  AuthTopBar,
  authStyles as styles,
  NewPasswordField,
} from "#/core/auth/auth-ui.tsx";
import { useAuth } from "#/core/auth/use-auth.ts";
import i18n, { pageTitle } from "#/lib/i18n.ts";

// better-auth's emailed link redirects here with `?token=`, or `?error=INVALID_TOKEN`.
const ResetPasswordSearch = Schema.Struct({
  token: Schema.optional(Schema.String),
  error: Schema.optional(Schema.String),
});

const ResetPasswordPage = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { token, error } = Route.useSearch();
  const { resetPassword } = useAuth();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const mismatch = confirm !== "" && confirm !== password;
  const invalidLink = token === undefined || error !== undefined;

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (token === undefined || mismatch) return;
    resetPassword.mutate(
      { token, newPassword: password },
      { onSuccess: () => void navigate({ to: "/login", search: { reset: true } }) },
    );
  };

  return (
    <>
      <AuthTopBar />
      <div className={styles.body}>
        <AuthHeader title={t("auth.resetPassword.title")} />
        {(invalidLink || resetPassword.error) && (
          <AuthErrorAlert code={resetPassword.error?.code ?? error ?? "INVALID_TOKEN"} />
        )}
        <form className={styles.form} onSubmit={onSubmit}>
          <NewPasswordField
            label={t("auth.resetPassword.newPassword")}
            value={password}
            onChange={setPassword}
          />
          <Field
            label={t("auth.resetPassword.confirm")}
            name="confirm"
            type="password"
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(event) => setConfirm(event.currentTarget.value)}
            error={mismatch ? t("auth.resetPassword.mismatch") : undefined}
          />
          <Button
            variant="primary"
            type="submit"
            className={styles.full}
            disabled={invalidLink || resetPassword.isPending}
          >
            {t("auth.resetPassword.submit")}
          </Button>
        </form>
      </div>
      <p className={styles.footer}>
        <Trans
          i18nKey="auth.resetPassword.newLink"
          components={{ forgot: <Link to="/forgot-password" /> }}
        />
      </p>
    </>
  );
};

export const Route = createFileRoute("/_auth/reset-password")({
  head: () => pageTitle(i18n.t("auth.resetPassword.title")),
  validateSearch: Schema.toStandardSchemaV1(ResetPasswordSearch),
  component: ResetPasswordPage,
});
