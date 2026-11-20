import { HttpApi, OpenApi } from "effect/http-api";

import { HealthApiGroup } from "#/core/health/index.ts";
import { CatalogApiGroup } from "#/features/catalog/index.ts";
import { BrandApiGroup, ColorwayApiGroup, YarnApiGroup } from "#/features/directory/index.ts";
import { PatternApiGroup } from "#/features/patterns/index.ts";
import { ProjectApiGroup } from "#/features/projects/index.ts";
import { SkeinApiGroup } from "#/features/stash/index.ts";
import { WishApiGroup } from "#/features/wishlist/index.ts";

// Authentication routes (`/api/auth/*`) are served by better-auth directly, see
// `auth-routes.ts`.
export class Api extends HttpApi.make("woolywonders")
  .add(BrandApiGroup)
  .add(YarnApiGroup)
  .add(ColorwayApiGroup)
  .add(SkeinApiGroup)
  .add(WishApiGroup)
  .add(PatternApiGroup)
  .add(ProjectApiGroup)
  .add(CatalogApiGroup)
  .add(HealthApiGroup)
  .prefix("/api")
  .annotateMerge(OpenApi.annotations({ title: "Woolywonders API" })) {}
