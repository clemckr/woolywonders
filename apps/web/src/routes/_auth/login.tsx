import type { SubmitEvent } from "react";

import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Schema } from "effect";
import { useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { Button } from "#/components/button.tsx";
import { Field } from "#/components/field.tsx";
import { Mascot } from "#/components/mascot.tsx";
import {
  AuthAlert,
  AuthErrorAlert,
  AuthHeader,
  AuthTopBar,
  GoogleButton,
  authStyles as styles,
} from "#/core/auth/auth-ui.tsx";
import { loginUrl, returnPath } from "#/core/auth/return-path.ts";
import { useAuth } from "#/core/auth/use-auth.ts";
import i18n, { pageTitle } from "#/lib/i18n.ts";

// `error`: set by better-auth when Google sign-in or an email verification link fails.
// `reset`: set after a new password was saved.
const LoginSearch = Schema.Struct({
  error: Schema.optional(Schema.String),
  reset: Schema.optional(Schema.Boolean),
});

const LoginPage = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const search = Route.useSearch();
  const { signIn, signInWithGoogle } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const failure = signIn.error ?? signInWithGoogle.error;
  const failed = failure !== null || search.error !== undefined;

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    signIn.mutate(
      {
        email,
        password,
        rememberMe,
        // An unverified email gets a fresh link on sign-in; it signs in and lands back here.
        callbackURL: loginUrl(search.redirect),
      },
      { onSuccess: () => void navigate({ href: returnPath(search.redirect) }) },
    );
  };

  return (
    <>
      <AuthTopBar />
      <div className={styles.body}>
        <AuthHeader
          title={t("auth.login.title")}
          subtitle={t("auth.login.subtitle")}
          mascot={
            failed && (
              <Mascot
                mood="oops"
                size={64}
                label={t("auth.mascotOups")}
                className={styles.mobileOnly}
              />
            )
          }
        />
        {search.reset && !failed && (
          <AuthAlert tone="success">
            <Trans i18nKey="auth.login.passwordReset" components={{ strong: <strong /> }} />
          </AuthAlert>
        )}
        <GoogleButton
          onClick={() => signInWithGoogle.mutate(search.redirect)}
          disabled={signInWithGoogle.isPending}
        />
        {failed && <AuthErrorAlert code={failure ? failure.code : search.error} />}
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
          <Field
            label={t("auth.password")}
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.currentTarget.value)}
          />
          <Link to="/forgot-password" className={styles.forgot}>
            {t("auth.login.forgotPassword")}
          </Link>
          <label className={styles.checkbox}>
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(event) => setRememberMe(event.currentTarget.checked)}
            />
            {t("auth.login.rememberMe")}
          </label>
          <Button
            variant="primary"
            type="submit"
            className={styles.full}
            disabled={signIn.isPending}
          >
            {t("auth.login.submit")}
          </Button>
        </form>
      </div>
      <p className={styles.footer}>
        <Trans
          i18nKey="auth.login.noAccount"
          components={{ signup: <Link to="/signup" search={{ redirect: search.redirect }} /> }}
        />
      </p>
    </>
  );
};

export const Route = createFileRoute("/_auth/login")({
  head: () => pageTitle(i18n.t("auth.login.submit")),
  validateSearch: Schema.toStandardSchemaV1(LoginSearch),
  component: LoginPage,
});
