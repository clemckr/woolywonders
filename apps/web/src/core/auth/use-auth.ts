import type { Effect } from "effect";

import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AuthError, SignInInput, SignUpInput, User } from "#/core/auth/auth-service.ts";

import { AuthService } from "#/core/auth/auth-service.ts";
import { runtime } from "#/lib/runtime.ts";

export const sessionQueryOptions = queryOptions({
  queryKey: ["auth", "session"],
  queryFn: ({ signal }) =>
    runtime.runPromise(
      AuthService.use((auth) => auth.getSession),
      { signal },
    ),
});

// `runPromise` rejects with the failure itself, so mutation errors are `AuthError`s.
const run =
  <I, A>(f: (auth: AuthService["Service"], input: I) => Effect.Effect<A, AuthError>) =>
  (input: I) =>
    runtime.runPromise(AuthService.use((auth) => f(auth, input)));

export function useAuth() {
  const queryClient = useQueryClient();
  const session = useQuery(sessionQueryOptions);

  const signIn = useMutation<User, AuthError, SignInInput>({
    mutationFn: run((auth, input) => auth.signIn(input)),
    onSuccess: (user) => queryClient.setQueryData(sessionQueryOptions.queryKey, user),
  });

  // Leaves the app for Google's consent page; the session exists once it comes back.
  const signInWithGoogle = useMutation<string, AuthError>({
    mutationFn: run((auth) =>
      auth.signInSocial({
        provider: "google",
        callbackURL: `${window.location.origin}/`,
        errorCallbackURL: `${window.location.origin}/login`,
      }),
    ),
    onSuccess: (url) => window.location.assign(url),
  });

  const signUp = useMutation<void, AuthError, SignUpInput>({
    mutationFn: run((auth, input) => auth.signUp(input)),
  });

  const sendVerificationEmail = useMutation<
    void,
    AuthError,
    { email: string; callbackURL: string }
  >({ mutationFn: run((auth, input) => auth.sendVerificationEmail(input)) });

  const requestPasswordReset = useMutation<void, AuthError, { email: string; redirectTo: string }>({
    mutationFn: run((auth, input) => auth.requestPasswordReset(input)),
  });

  const resetPassword = useMutation<void, AuthError, { token: string; newPassword: string }>({
    mutationFn: run((auth, input) => auth.resetPassword(input)),
  });

  const signOut = useMutation({
    mutationFn: () => runtime.runPromise(AuthService.use((auth) => auth.signOut)),
    onSuccess: () => queryClient.setQueryData(sessionQueryOptions.queryKey, null),
  });

  return {
    user: session.data ?? null,
    isPending: session.isPending,
    signIn,
    signInWithGoogle,
    signUp,
    sendVerificationEmail,
    requestPasswordReset,
    resetPassword,
    signOut,
  };
}
