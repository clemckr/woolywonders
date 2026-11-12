import type { Headers, HttpServerError, HttpServerRequest, HttpServerResponse } from "effect/http";

import { betterAuth } from "better-auth";
import { Config, Context, Effect, Layer, Option, Redacted, Schema } from "effect";
import { HttpEffect } from "effect/http";
import { Pool } from "pg";

import type { Mail } from "#/core/mailer/mailer-service.ts";

import { isProduction, requiredInProduction } from "#/core/config/production-config.ts";
import { DatabaseLayer } from "#/core/database/database-layer.ts";
import { Mailer } from "#/core/mailer/mailer-service.ts";
import { Storage } from "#/core/storage/storage-service.ts";

// better-auth serves every route under it, see `auth-routes.ts`.
export const AUTH_BASE_PATH = "/api/auth";

// Shared by the server layer below and by `auth-cli.ts`, so the better-auth CLI
// generates migrations from the exact same configuration.
export const makeBetterAuth = (options: {
  readonly pool: Pool;
  readonly baseURL: string;
  // better-auth falls back to a built-in dev secret when unset and refuses it in production.
  readonly secret?: string | undefined;
  readonly trustedOrigins: ReadonlyArray<string>;
  readonly google?: { readonly clientId: string; readonly clientSecret: string } | undefined;
  // Fire and forget: awaiting delivery would leak whether an email exists through timing.
  readonly sendMail: (mail: Mail) => void;
  // Runs once the user row (and its cascaded rows) is gone; fire and forget.
  readonly onUserDeleted?: ((userId: string) => void) | undefined;
}) =>
  betterAuth({
    database: options.pool,
    baseURL: options.baseURL,
    basePath: AUTH_BASE_PATH,
    secret: options.secret,
    trustedOrigins: [...options.trustedOrigins],
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      sendResetPassword: async ({ user, url }) =>
        options.sendMail({
          to: user.email,
          subject: "Reset your Woolywonders password",
          html: `<p>Click <a href="${url}">here</a> to reset your password.</p>`,
        }),
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) =>
        options.sendMail({
          to: user.email,
          subject: "Verify your Woolywonders email",
          html: `<p>Click <a href="${url}">here</a> to verify your email.</p>`,
        }),
    },
    user: {
      deleteUser: {
        enabled: true,
        // Always confirm by email: Google users have no password to re-enter,
        // and a stolen session alone must not be enough to delete an account.
        sendDeleteAccountVerification: async ({ user, url }) =>
          options.sendMail({
            to: user.email,
            subject: "Confirm your Woolywonders account deletion",
            html: `<p>Click <a href="${url}">here</a> to permanently delete your account.</p>`,
          }),
        afterDelete: async (user) => options.onUserDeleted?.(user.id),
      },
    },
    socialProviders: options.google ? { google: options.google } : {},
  });

export type AuthSession = ReturnType<typeof makeBetterAuth>["$Infer"]["Session"];

export class AuthService extends Context.Service<
  AuthService,
  {
    readonly handler: Effect.Effect<
      HttpServerResponse.HttpServerResponse,
      HttpServerError.HttpServerError,
      HttpServerRequest.HttpServerRequest
    >;
    getSession(headers: Headers.Headers): Effect.Effect<Option.Option<AuthSession>>;
  }
>()("woolywonders/api/core/auth/AuthService") {
  static readonly layer = Layer.effect(
    AuthService,
    Effect.gen(function* () {
      const production = yield* isProduction;
      const config = yield* Config.all({
        databaseUrl: Config.Redacted("DATABASE_URL"),
        secret: requiredInProduction(
          Config.schema(
            Schema.Redacted(
              production ? Schema.String.check(Schema.isMinLength(32)) : Schema.String,
            ),
            "BETTER_AUTH_SECRET",
          ),
        ),
        baseURL: requiredInProduction(
          Config.schema(
            production
              ? Schema.URL.check(
                  Schema.makeFilter((url) => url.protocol === "https:" || "must use https"),
                )
              : Schema.URL,
            "BETTER_AUTH_URL",
          ),
        ),
        trustedOrigins: Config.Array(Schema.String, "TRUSTED_ORIGINS").pipe(Config.withDefault([])),
      });
      const google = yield* requiredInProduction(
        Config.all({
          clientId: Config.String("GOOGLE_CLIENT_ID"),
          clientSecret: Config.Redacted("GOOGLE_CLIENT_SECRET"),
        }),
      );
      const mailer = yield* Mailer;
      const storage = yield* Storage;
      const context = yield* Effect.context();

      // better-auth talks to Postgres through its own `pg` pool.
      const pool = yield* Effect.acquireRelease(
        Effect.sync(() => new Pool({ connectionString: Redacted.value(config.databaseUrl) })),
        (self) => Effect.promise(() => self.end()),
      );

      const auth = makeBetterAuth({
        pool,
        baseURL: Option.match(config.baseURL, {
          onNone: () => "http://localhost:3000",
          onSome: (url) => url.origin,
        }),
        secret: Option.getOrUndefined(Option.map(config.secret, Redacted.value)),
        trustedOrigins: config.trustedOrigins,
        google: Option.getOrUndefined(
          Option.map(google, ({ clientId, clientSecret }) => ({
            clientId,
            clientSecret: Redacted.value(clientSecret),
          })),
        ),
        sendMail: (mail) =>
          mailer.send(mail).pipe(Effect.catch(Effect.logError), Effect.runForkWith(context)),
        // ponytail: a failed cleanup only logs and leaves orphaned objects; add a
        // retry queue or periodic sweep if that ever matters.
        onUserDeleted: (userId) =>
          storage
            .deletePrefix(`users/${userId}/`)
            .pipe(Effect.catch(Effect.logError), Effect.runForkWith(context)),
      });

      const getSession = Effect.fn("AuthService.getSession")(function* (headers: Headers.Headers) {
        const session = yield* Effect.promise(() =>
          auth.api.getSession({ headers: new globalThis.Headers(headers) }),
        );
        return Option.fromNullishOr(session);
      });

      return AuthService.of({
        handler: HttpEffect.fromWebHandler(auth.handler),
        getSession,
      });
    }),
  ).pipe(
    // better-auth validates its schema on startup, so the migrations must have
    // run before it is created. `Mailer` and `Storage` are left to the app so
    // tests can stub them.
    Layer.provide(DatabaseLayer),
  );
}
