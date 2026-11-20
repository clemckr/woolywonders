import { NodeHttpServer } from "@effect/platform-node";
import { Api } from "@woolywonders/core";
import { Config, Layer } from "effect";
import { HttpMiddleware, HttpRouter } from "effect/http";
import { HttpApiBuilder, HttpApiScalar } from "effect/http-api";
import { createServer } from "node:http";

import { AuthRoutes } from "#/core/auth/auth-routes.ts";
import { AUTH_BASE_PATH } from "#/core/auth/auth-service.ts";
import { HealthHttpHandlers } from "#/core/health/health-http.ts";
import { AuthBodyLimitMiddleware, MaxBodySizeLayer } from "#/core/http/body-limit.ts";
import { IpRateLimitMiddleware } from "#/core/http/rate-limit.ts";
import { RequestIdMiddleware } from "#/core/http/request-id.ts";
import { Mailer } from "#/core/mailer/mailer-service.ts";
import { Storage } from "#/core/storage/storage-service.ts";
import { CatalogHttpHandlers } from "#/features/catalog/catalog-http.ts";
import { BrandHttpHandlers } from "#/features/directory/brand-http.ts";
import { ColorwayHttpHandlers } from "#/features/directory/colorway-http.ts";
import { YarnHttpHandlers } from "#/features/directory/yarn-http.ts";
import { PatternHttpHandlers } from "#/features/patterns/pattern-http.ts";
import { ProjectHttpHandlers } from "#/features/projects/project-http.ts";
import { SkeinHttpHandlers } from "#/features/stash/skein-http.ts";
import { WishHttpHandlers } from "#/features/wishlist/wish-http.ts";

const ApiRoutes = HttpApiBuilder.layer(Api, { openapiPath: "/api/openapi.json" }).pipe(
  Layer.provide([
    BrandHttpHandlers,
    YarnHttpHandlers,
    ColorwayHttpHandlers,
    SkeinHttpHandlers,
    WishHttpHandlers,
    PatternHttpHandlers,
    ProjectHttpHandlers,
    CatalogHttpHandlers,
    HealthHttpHandlers,
  ]),
);

const DocsRoute = HttpApiScalar.layer(Api, { path: "/api/docs" });

export const AllRoutes = Layer.mergeAll(ApiRoutes, DocsRoute, AuthRoutes);

// better-auth URLs carry tokens (verify-email, reset-password, OAuth callback
// code) that server spans would record in `url.full` and `url.query`.
const AuthTracerDisabledLayer = Layer.succeed(HttpMiddleware.TracerDisabledWhen)((request) =>
  request.url.startsWith(`${AUTH_BASE_PATH}/`),
);

export const HttpServerLayer = HttpRouter.serve(
  Layer.mergeAll(AllRoutes, IpRateLimitMiddleware, AuthBodyLimitMiddleware),
  // RequestIdMiddleware runs the request logger itself.
  { disableLogger: true, middleware: RequestIdMiddleware },
).pipe(
  Layer.provide([Mailer.layer, Storage.layer, AuthTracerDisabledLayer, MaxBodySizeLayer]),
  Layer.provide(
    NodeHttpServer.layerConfig(createServer, {
      port: Config.Port("PORT").pipe(Config.withDefault(3000)),
    }),
  ),
);
