import { Schema } from "effect";
import {
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiMiddleware,
  HttpApiSecurity,
  OpenApi,
} from "effect/http-api";

import { Unauthorized } from "#/core/auth/index.ts";

export class ServiceUnavailable extends Schema.TaggedError<ServiceUnavailable>()(
  "ServiceUnavailable",
  { failed: Schema.Array(Schema.Literals(["database", "storage"])) },
  { httpApiStatus: 503 },
) {}

// Checks the `HEALTH_TOKEN` bearer token. The implementation lives in
// `health-http.ts`, see `Authentication` for why.
export class HealthAuthentication extends HttpApiMiddleware.Service<HealthAuthentication>()(
  "woolywonders/core/core/health/HealthAuthentication",
  { security: { bearer: HttpApiSecurity.bearer }, error: Unauthorized },
) {}

const HealthStatus = Schema.Struct({ status: Schema.Literal("ok") });

export class HealthApiGroup extends HttpApiGroup.make("health")
  .add(
    HttpApiEndpoint.get("check", "/check", { success: HealthStatus }).annotate(
      OpenApi.Description,
      "Liveness: the API is up",
    ),
    HttpApiEndpoint.get("ready", "/ready", { success: HealthStatus, error: ServiceUnavailable })
      .middleware(HealthAuthentication)
      .annotate(OpenApi.Description, "Readiness: the database and object storage answer"),
  )
  .prefix("/health")
  .annotateMerge(OpenApi.annotations({ title: "Health" })) {}
