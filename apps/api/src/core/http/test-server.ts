import { NodeHttpServer } from "@effect/platform-node";
import { PgClient } from "@effect/sql-pg";
import { assert } from "@effect/vitest";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { Api } from "@woolywonders/core";
import { Config, ConfigProvider, Effect, Layer } from "effect";
import { Cookies, HttpClient, HttpClientRequest, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";

import type { Mail } from "#/core/mailer/mailer-service.ts";

import { AllRoutes } from "#/core/http/http-server-layer.ts";
import { Mailer } from "#/core/mailer/mailer-service.ts";
import { Storage, StorageError } from "#/core/storage/storage-service.ts";

// Shared by the HTTP API tests: each test file gets its own server and database.

// The whole app (better-auth, migrations, handlers) against a real Postgres.
const TestConfigLayer = Layer.unwrap(
  Effect.gen(function* () {
    const container = yield* Effect.acquireRelease(
      Effect.promise(() => new PostgreSqlContainer("postgres:18-alpine").start()),
      (started) => Effect.promise(() => started.stop()),
    );
    return ConfigProvider.layer(
      ConfigProvider.fromUnknown({
        DATABASE_URL: container.getConnectionUri(),
        BETTER_AUTH_SECRET: "integration-test-secret-integration-test",
      }),
    );
  }),
);

const sentMails: Array<Mail> = [];
const TestMailerLayer = Layer.succeed(
  Mailer,
  Mailer.of({ send: (mail) => Effect.sync(() => void sentMails.push(mail)) }),
);

// Object keys mapped to their content type.
export const storedObjects = new Map<string, string>();
const storedBodies = new Map<string, Uint8Array>();
const forget = (key: string) => {
  storedObjects.delete(key);
  storedBodies.delete(key);
};
const TestStorageLayer = Layer.succeed(
  Storage,
  Storage.of({
    put: (key, body, contentType) =>
      Effect.sync(() => {
        storedObjects.set(key, contentType);
        storedBodies.set(key, body);
      }),
    get: (key) =>
      Effect.fromNullishOr(storedBodies.get(key)).pipe(
        Effect.mapError(() => new StorageError({ message: `No object at "${key}"` })),
      ),
    delete: (key) => Effect.sync(() => forget(key)),
    deletePrefix: (prefix) =>
      Effect.sync(() => {
        for (const key of storedObjects.keys()) {
          if (key.startsWith(prefix)) forget(key);
        }
      }),
    url: (key) => `https://images.test/${key}`,
    check: Effect.void,
  }),
);

export const TestServerLayer = HttpRouter.serve(AllRoutes, {
  disableListenLog: true,
  disableLogger: true,
}).pipe(
  // The app's database, for states the API cannot reach quickly.
  Layer.merge(PgClient.layerConfig({ url: Config.Redacted("DATABASE_URL") })),
  Layer.provideMerge(NodeHttpServer.layerTest),
  Layer.provide([TestConfigLayer, TestMailerLayer, TestStorageLayer]),
);

// Signs a new user up through better-auth, follows the verification email and
// returns their session cookie.
export const signUpCookie = Effect.fn(function* (email: string) {
  const http = yield* HttpClient.HttpClient;
  const signUpResponse = yield* http.execute(
    HttpClientRequest.post("/api/auth/sign-up/email").pipe(
      HttpClientRequest.bodyJsonUnsafe({ email, password: "correct-horse-battery", name: email }),
    ),
  );
  assert.strictEqual(signUpResponse.status, 200);

  const mail = sentMails.find((sent) => sent.to === email);
  const token = /token=([^&"]+)/.exec(mail?.html ?? "")?.[1];
  const response = yield* http.get(`/api/auth/verify-email?token=${token}`);
  assert.strictEqual(response.status, 200);
  return Cookies.toCookieHeader(response.cookies);
});

// A typed client carrying a new user's session cookie.
export const signUp = Effect.fn(function* (email: string) {
  const cookie = yield* signUpCookie(email);
  return yield* HttpApiClient.make(Api, {
    transformClient: HttpClient.mapRequest(HttpClientRequest.setHeader("cookie", cookie)),
  });
});
