import type { HttpClientError } from "effect/http";

import { UserId } from "@woolywonders/core";
import { Context, Effect, Layer, Schema } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

export const User = Schema.Struct({
  id: UserId,
  email: Schema.String,
  name: Schema.String,
});
export type User = typeof User.Type;

export class AuthError extends Schema.TaggedError<AuthError>()("AuthError", {
  // better-auth error code, e.g. `INVALID_EMAIL_OR_PASSWORD` or `EMAIL_NOT_VERIFIED`.
  code: Schema.optional(Schema.String),
  message: Schema.String,
}) {}

const AuthErrorBody = Schema.Struct({
  code: Schema.optional(Schema.String),
  message: Schema.String,
});

// `get-session` answers `null` when signed out.
const SessionBody = Schema.NullOr(Schema.Struct({ user: User }));
const UserBody = Schema.Struct({ user: User });
const RedirectBody = Schema.Struct({ url: Schema.String });

export interface SignInInput {
  email: string;
  password: string;
  /** `false` ends the session with the browser. */
  rememberMe: boolean;
  /** Where the verification link sent to an unverified email lands. */
  callbackURL: string;
}

export interface SignUpInput {
  email: string;
  password: string;
  /** Where the verification link lands. */
  callbackURL: string;
}

// Talks to the better-auth routes under `/api/auth`. Same-origin requests, so
// fetch sends and receives the session cookie on its own.
export class AuthService extends Context.Service<
  AuthService,
  {
    readonly getSession: Effect.Effect<User | null, AuthError>;
    signIn(input: SignInInput): Effect.Effect<User, AuthError>;
    /** Resolves to the provider's consent page URL, for the browser to navigate to. */
    signInSocial(input: {
      provider: "google";
      callbackURL: string;
      errorCallbackURL: string;
    }): Effect.Effect<string, AuthError>;
    signUp(input: SignUpInput): Effect.Effect<void, AuthError>;
    sendVerificationEmail(input: {
      email: string;
      callbackURL: string;
    }): Effect.Effect<void, AuthError>;
    requestPasswordReset(input: {
      email: string;
      redirectTo: string;
    }): Effect.Effect<void, AuthError>;
    resetPassword(input: { token: string; newPassword: string }): Effect.Effect<void, AuthError>;
    readonly signOut: Effect.Effect<void, AuthError>;
  }
>()("woolywonders/web/core/auth/AuthService") {
  static readonly layer = Layer.effect(
    AuthService,
    Effect.gen(function* () {
      const client = (yield* HttpClient.HttpClient).pipe(
        HttpClient.mapRequest(HttpClientRequest.prependUrl("/api/auth")),
      );

      // Turns better-auth's `{ code, message }` error responses into `AuthError`.
      const send = (request: HttpClientRequest.HttpClientRequest) =>
        client.execute(request).pipe(
          Effect.filterOrElse(
            (response: HttpClientResponse.HttpClientResponse) => response.status < 300,
            (response) =>
              HttpClientResponse.schemaBodyJson(AuthErrorBody)(response).pipe(
                Effect.flatMap((body) => Effect.fail(new AuthError(body))),
              ),
          ),
        );

      const toAuthError = Effect.mapError(
        (cause: AuthError | HttpClientError.HttpClientError | Schema.SchemaError) =>
          cause._tag === "AuthError" ? cause : new AuthError({ message: cause.message }),
      );

      const getSession = send(HttpClientRequest.get("/get-session")).pipe(
        Effect.flatMap(HttpClientResponse.schemaBodyJson(SessionBody)),
        Effect.map((body) => body?.user ?? null),
        toAuthError,
      );

      const post = (url: string, body: unknown) =>
        send(HttpClientRequest.post(url).pipe(HttpClientRequest.bodyJsonUnsafe(body)));

      const signIn = Effect.fnUntraced(function* (input: SignInInput) {
        const { user } = yield* post("/sign-in/email", input).pipe(
          Effect.flatMap(HttpClientResponse.schemaBodyJson(UserBody)),
        );
        return user;
      }, toAuthError);

      const signInSocial = Effect.fnUntraced(function* (input: {
        provider: "google";
        callbackURL: string;
        errorCallbackURL: string;
      }) {
        const { url } = yield* post("/sign-in/social", { ...input, disableRedirect: true }).pipe(
          Effect.flatMap(HttpClientResponse.schemaBodyJson(RedirectBody)),
        );
        return url;
      }, toAuthError);

      // Email verification is required, so signing up does not create a session. better-auth
      // requires a name; nothing shows it, so email sign-ups leave it empty.
      const signUp = Effect.fnUntraced(function* (input: SignUpInput) {
        yield* post("/sign-up/email", { ...input, name: "" });
      }, toAuthError);

      const sendVerificationEmail = Effect.fnUntraced(function* (input: {
        email: string;
        callbackURL: string;
      }) {
        yield* post("/send-verification-email", input);
      }, toAuthError);

      // Answers success whether or not the email exists, so it cannot be used to probe accounts.
      const requestPasswordReset = Effect.fnUntraced(function* (input: {
        email: string;
        redirectTo: string;
      }) {
        yield* post("/request-password-reset", input);
      }, toAuthError);

      const resetPassword = Effect.fnUntraced(function* (input: {
        token: string;
        newPassword: string;
      }) {
        yield* post("/reset-password", input);
      }, toAuthError);

      const signOut = post("/sign-out", {}).pipe(Effect.asVoid, toAuthError);

      return AuthService.of({
        getSession,
        signIn,
        signInSocial,
        signUp,
        sendVerificationEmail,
        requestPasswordReset,
        resetPassword,
        signOut,
      });
    }),
  ).pipe(Layer.provide(FetchHttpClient.layer));
}
