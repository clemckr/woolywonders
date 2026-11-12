import { Context, Schema } from "effect";
import { HttpApiMiddleware } from "effect/http-api";

// better-auth generates text ids, so this is not a UUID.
export const UserId = Schema.String.pipe(Schema.brand("UserId"));
export type UserId = typeof UserId.Type;

export class CurrentUser extends Context.Service<
  CurrentUser,
  {
    readonly id: UserId;
    readonly email: string;
    readonly name: string;
  }
>()("woolywonders/core/core/auth/CurrentUser") {}

export class Unauthorized extends Schema.TaggedError<Unauthorized>()(
  "Unauthorized",
  { message: Schema.String },
  { httpApiStatus: 401 },
) {}

// Reads the better-auth session cookie and provides the `CurrentUser`. The
// implementation lives in `auth-middleware-layer.ts`, so this definition can be
// shared with clients without leaking server code.
export class Authentication extends HttpApiMiddleware.Service<
  Authentication,
  { provides: CurrentUser }
>()("woolywonders/core/core/auth/Authentication", {
  error: Unauthorized,
}) {}
