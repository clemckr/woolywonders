import { Api } from "@woolywonders/core";
import { Context, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { HttpApiClient } from "effect/http-api";

// Same-origin requests (`/api` is proxied in dev), so fetch sends the
// better-auth session cookie without a base URL or client middleware.
export class ApiClient extends Context.Service<ApiClient, HttpApiClient.ForApi<typeof Api>>()(
  "woolywonders/web/lib/ApiClient",
) {
  static readonly layer = Layer.effect(ApiClient, HttpApiClient.make(Api)).pipe(
    Layer.provide(FetchHttpClient.layer),
  );
}
