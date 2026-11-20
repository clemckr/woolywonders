import { Layer, ManagedRuntime } from "effect";

import { AuthService } from "#/core/auth/auth-service.ts";
import { CatalogService } from "#/features/catalog/services/catalog-service.ts";
import { YarnService } from "#/features/directory/services/yarn-service.ts";
import { PatternService } from "#/features/patterns/services/pattern-service.ts";
import { ProjectService } from "#/features/projects/services/project-service.ts";
import { StashService } from "#/features/stash/services/stash-service.ts";
import { WishlistService } from "#/features/wishlist/services/wishlist-service.ts";

// Runs the app's Effect services from React, e.g. in TanStack Query functions.
export const runtime = ManagedRuntime.make(
  Layer.mergeAll(
    AuthService.layer,
    YarnService.layer,
    StashService.layer,
    CatalogService.layer,
    WishlistService.layer,
    PatternService.layer,
    ProjectService.layer,
  ),
);
