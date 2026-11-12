import {
  Config,
  Context,
  Effect,
  identity,
  Layer,
  Option,
  Redacted,
  Schedule,
  Schema,
} from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";

import { requiredInProduction } from "#/core/config/production-config.ts";

// Only the message is kept: the underlying request holds the mail body, whose
// links carry auth tokens that must not reach logs.
export class MailerError extends Schema.TaggedError<MailerError>()("MailerError", {
  message: Schema.String,
}) {}

export interface Mail {
  readonly to: string | ReadonlyArray<string>;
  readonly subject: string;
  readonly html: string;
  readonly text?: string;
}

// Mailpit's send API (https://mailpit.axllent.org/docs/api-v1/) wants addresses
// as objects, so "Name <email>" is split.
const mailpitAddress = (address: string) => {
  const match = /^(.*?)\s*<(.+)>$/.exec(address);
  return match ? { Name: match[1], Email: match[2] } : { Email: address };
};

// Sends through the Resend REST API (https://resend.com/docs/api-reference/emails/send-email),
// or through Mailpit's HTTP API when no Resend key is set (local development).
export class Mailer extends Context.Service<
  Mailer,
  {
    send(mail: Mail): Effect.Effect<void, MailerError>;
  }
>()("woolywonders/api/core/mailer/Mailer") {
  static readonly layerNoDeps = Layer.effect(
    Mailer,
    Effect.gen(function* () {
      const apiKey = yield* requiredInProduction(Config.Redacted("RESEND_API_KEY"));
      const from = yield* Config.String("MAIL_FROM");

      // Lets the API run locally without a Resend account: mails land in
      // Mailpit (compose.yaml). Production refuses to start without a key instead.
      const target = Option.isSome(apiKey)
        ? {
            url: "https://api.resend.com/emails",
            authorize: HttpClientRequest.bearerToken(Redacted.value(apiKey.value)),
            body: (mail: Mail) => ({ ...mail, from }),
          }
        : {
            url: `${yield* Config.String("MAILPIT_URL").pipe(Config.withDefault("http://localhost:8025"))}/api/v1/send`,
            authorize: identity<HttpClientRequest.HttpClientRequest>,
            body: (mail: Mail) => ({
              From: mailpitAddress(from),
              To: [mail.to].flat().map(mailpitAddress),
              Subject: mail.subject,
              HTML: mail.html,
              Text: mail.text,
            }),
          };
      if (Option.isNone(apiKey)) {
        yield* Effect.logInfo(`RESEND_API_KEY is not set, emails will be sent to ${target.url}`);
      }

      const client = (yield* HttpClient.HttpClient).pipe(
        HttpClient.mapRequest(target.authorize),
        HttpClient.filterStatusOk,
        // Per attempt, so a hung request is retried: retryTransient treats
        // TimeoutError as transient.
        HttpClient.transformResponse(Effect.timeout("5 seconds")),
        HttpClient.retryTransient({ schedule: Schedule.exponential(200), times: 3 }),
      );

      const send = Effect.fn("Mailer.send")(function* (mail: Mail) {
        yield* Effect.annotateCurrentSpan({ subject: mail.subject });
        yield* HttpClientRequest.post(target.url).pipe(
          HttpClientRequest.bodyJsonUnsafe(target.body(mail)),
          // Set once per send so every retry reuses it: Resend then drops the
          // duplicate if a timed-out attempt actually went through.
          HttpClientRequest.setHeader("Idempotency-Key", crypto.randomUUID()),
          client.execute,
          Effect.mapError((error) => new MailerError({ message: error.message })),
        );
      });

      return Mailer.of({ send });
    }),
  );

  static readonly layer = this.layerNoDeps.pipe(Layer.provide(FetchHttpClient.layer));
}
