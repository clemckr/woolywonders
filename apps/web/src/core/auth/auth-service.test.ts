import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";

import { AuthService } from "#/core/auth/auth-service.ts";

// Runs `effect` against a fetch that always answers `response`.
const run = <A, E>(effect: Effect.Effect<A, E, AuthService>, response: Response) =>
  effect.pipe(
    // oxlint-disable-next-line effecttsgo/strict-effect-provide
    Effect.provide(
      AuthService.layer.pipe(
        Layer.provide(Layer.succeed(FetchHttpClient.Fetch, () => Promise.resolve(response))),
      ),
    ),
    Effect.runPromise,
  );

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const getSession = AuthService.use((auth) => auth.getSession);
const signIn = AuthService.use((auth) =>
  auth.signIn({ email: "a@b.c", password: "x", rememberMe: true, callbackURL: "/" }),
).pipe(Effect.flip);

test("decodes the signed-in user and a signed-out session", async () => {
  const user = { id: "u1", email: "a@b.c", name: "A" };
  expect(await run(getSession, json({ session: {}, user }))).toEqual(user);
  expect(await run(getSession, json(null))).toBeNull();
});

test("maps better-auth errors and unexpected responses to AuthError", async () => {
  expect(
    await run(
      signIn,
      json({ code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid email or password" }, 401),
    ),
  ).toMatchObject({
    _tag: "AuthError",
    code: "INVALID_EMAIL_OR_PASSWORD",
    message: "Invalid email or password",
  });
  expect((await run(signIn, new Response("<html>", { status: 502 })))._tag).toBe("AuthError");
});
