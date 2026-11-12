import type { HttpClientRequest } from "effect/http";

import { assert, layer } from "@effect/vitest";
import { Config, ConfigProvider, Effect, Fiber, Layer } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";

import { Mailer } from "#/core/mailer/mailer-service.ts";

const bodyJson = (request: HttpClientRequest.HttpClientRequest) =>
  request.body._tag === "Uint8Array"
    ? JSON.parse(new TextDecoder().decode(request.body.body))
    : undefined;

let lastRequest: { url: URL; request: HttpClientRequest.HttpClientRequest } | undefined;
let attempts = 0;
const idempotencyKeys: Array<string | undefined> = [];

// Resend rejects any mail sent to "invalid" and never answers for "hang".
const StubClientLayer = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make((request, url) =>
    Effect.suspend(() => {
      lastRequest = { url, request };
      attempts++;
      idempotencyKeys.push(request.headers["idempotency-key"]);
      const to = bodyJson(request).to;
      if (to === "hang") return Effect.never;
      const status = to === "invalid" ? 422 : 200;
      return Effect.succeed(HttpClientResponse.fromWeb(request, new Response("{}", { status })));
    }),
  ),
);

const TestLayer = Mailer.layerNoDeps.pipe(
  Layer.provide(StubClientLayer),
  Layer.provide(
    ConfigProvider.layer(
      ConfigProvider.fromUnknown({
        RESEND_API_KEY: "re_test",
        MAIL_FROM: "Woolywonders <hi@test.dev>",
      }),
    ),
  ),
);

layer(TestLayer)("Mailer", (it) => {
  it.effect("posts the mail to Resend with the configured sender", () =>
    Effect.gen(function* () {
      const mailer = yield* Mailer;
      yield* mailer.send({ to: "knitter@test.dev", subject: "Hello", html: "<p>Hi</p>" });

      assert.strictEqual(lastRequest?.url.href, "https://api.resend.com/emails");
      assert.strictEqual(lastRequest?.request.headers["authorization"], "Bearer re_test");
      assert.deepStrictEqual(lastRequest && bodyJson(lastRequest.request), {
        to: "knitter@test.dev",
        subject: "Hello",
        html: "<p>Hi</p>",
        from: "Woolywonders <hi@test.dev>",
      });
    }),
  );

  it.effect("fails with MailerError when Resend rejects the mail", () =>
    Effect.gen(function* () {
      const mailer = yield* Mailer;
      const error = yield* mailer
        .send({ to: "invalid", subject: "Hello", html: "<p>Hi</p>" })
        .pipe(Effect.flip);
      assert.strictEqual(error._tag, "MailerError");
      assert.notInclude(JSON.stringify(error), "<p>Hi</p>");
    }),
  );

  it.effect("times out and retries a hung request, then fails with MailerError", () =>
    Effect.gen(function* () {
      const mailer = yield* Mailer;
      attempts = 0;
      idempotencyKeys.length = 0;
      const fiber = yield* mailer
        .send({ to: "hang", subject: "Hello", html: "<p>Hi</p>" })
        .pipe(Effect.flip, Effect.forkChild);
      yield* TestClock.adjust("1 minute");
      const error = yield* Fiber.join(fiber);
      assert.strictEqual(error._tag, "MailerError");
      assert.include(error.message, "timed out");
      assert.strictEqual(attempts, 4);
      assert.isNotEmpty(idempotencyKeys[0]);
      assert.deepStrictEqual(idempotencyKeys, Array(4).fill(idempotencyKeys[0]));
    }),
  );

  it.effect("uses a different idempotency key for each mail", () =>
    Effect.gen(function* () {
      const mailer = yield* Mailer;
      idempotencyKeys.length = 0;
      const mail = { to: "knitter@test.dev", subject: "Hello", html: "<p>Hi</p>" };
      yield* mailer.send(mail);
      yield* mailer.send(mail);
      assert.strictEqual(new Set(idempotencyKeys).size, 2);
    }),
  );

  it.effect("refuses to start in production without RESEND_API_KEY", () =>
    Effect.gen(function* () {
      const error = yield* Layer.build(
        Mailer.layerNoDeps.pipe(
          Layer.provide(StubClientLayer),
          Layer.provide(
            ConfigProvider.layer(ConfigProvider.fromEnv({ env: { NODE_ENV: "production" } })),
          ),
          // Bypass the Mailer already built for this suite.
          Layer.fresh,
        ),
      ).pipe(Effect.scoped, Effect.flip);
      assert.instanceOf(error, Config.ConfigError);
    }),
  );
});

// Without a key (unset, or empty as in `.env.example`) mails go to Mailpit.
for (const env of [{}, { RESEND_API_KEY: "" }]) {
  layer(
    Mailer.layerNoDeps.pipe(
      Layer.provide(StubClientLayer),
      Layer.provide(
        ConfigProvider.layer(
          ConfigProvider.fromEnv({ env: { ...env, MAIL_FROM: "Woolywonders <hi@test.dev>" } }),
        ),
      ),
    ),
  )(`Mailer without RESEND_API_KEY (${JSON.stringify(env)})`, (it) => {
    it.effect("posts the mail to Mailpit", () =>
      Effect.gen(function* () {
        const mailer = yield* Mailer;
        yield* mailer.send({ to: "knitter@test.dev", subject: "Hello", html: "<p>Hi</p>" });

        assert.strictEqual(lastRequest?.url.href, "http://localhost:8025/api/v1/send");
        assert.isUndefined(lastRequest?.request.headers["authorization"]);
        assert.deepStrictEqual(lastRequest && bodyJson(lastRequest.request), {
          From: { Name: "Woolywonders", Email: "hi@test.dev" },
          To: [{ Email: "knitter@test.dev" }],
          Subject: "Hello",
          HTML: "<p>Hi</p>",
        });
      }),
    );
  });
}
