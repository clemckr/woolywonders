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
  GoogleButton,
  NewPasswordField,
} from "#/core/auth/auth-ui.tsx";
import { loginUrl } from "#/core/auth/return-path.ts";
import { useAuth } from "#/core/auth/use-auth.ts";
import i18n, { pageTitle } from "#/lib/i18n.ts";

const SignupPage = () => {
  const { t } = useTranslation();
  const search = Route.useSearch();
  const { signUp, signInWithGoogle, sendVerificationEmail } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [sent, setSent] = useState(false);
  // The verification link signs in and lands on /login, which sends signed-in users on.
  const callbackURL = loginUrl(search.redirect);

  if (sent) {
    return (
      <CheckEmail
        kind="verify"
        email={email}
        onResend={() => sendVerificationEmail.mutate({ email, callbackURL })}
        onFix={() => {
          signUp.reset();
          setSent(false);
        }}
        error={sendVerificationEmail.error}
      />
    );
  }

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    signUp.mutate({ email, password, callbackURL }, { onSuccess: () => setSent(true) });
  };

  const failure = signUp.error ?? signInWithGoogle.error;

  return (
    <>
      <AuthTopBar>
        <Link to="/login" className={styles.back} aria-label={t("auth.back")}>
          <Icon name="chevron-gauche" />
        </Link>
      </AuthTopBar>
      <div className={styles.body}>
        <AuthHeader title={t("auth.signup.title")} subtitle={t("auth.signup.subtitle")} />
        <GoogleButton
          onClick={() => signInWithGoogle.mutate(search.redirect)}
          disabled={signInWithGoogle.isPending}
        />
        {failure && <AuthErrorAlert code={failure.code} />}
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
          <NewPasswordField label={t("auth.password")} value={password} onChange={setPassword} />
          <Button
            variant="primary"
            type="submit"
            className={styles.full}
            disabled={signUp.isPending}
          >
            {t("auth.signup.submit")}
          </Button>
        </form>
      </div>
      <p className={styles.footer}>
        <Trans
          i18nKey="auth.signup.hasAccount"
          components={{ login: <Link to="/login" search={{ redirect: search.redirect }} /> }}
        />
      </p>
    </>
  );
};

export const Route = createFileRoute("/_auth/signup")({
  head: () => pageTitle(i18n.t("auth.signup.submit")),
  component: SignupPage,
});
