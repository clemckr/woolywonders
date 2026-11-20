import { Api, CurrentUser } from "@woolywonders/core";
import { Effect, Layer } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { AuthenticationLayer } from "#/core/auth/auth-middleware-layer.ts";
import { ProjectService } from "#/features/projects/project-service.ts";

export const ProjectHttpHandlersNoDeps = HttpApiBuilder.group(
  Api,
  "projects",
  Effect.fn(function* (handlers) {
    const projects = yield* ProjectService;

    return handlers.handleAll({
      list: Effect.fn(function* ({ query }) {
        const user = yield* CurrentUser;
        return yield* projects.list(user.id, query);
      }),
      getById: Effect.fn(function* ({ params }) {
        const user = yield* CurrentUser;
        return yield* projects.findById(user.id, params.id);
      }),
      create: Effect.fn(function* ({ payload }) {
        const user = yield* CurrentUser;
        return yield* projects.create(user.id, payload);
      }),
      update: Effect.fn(function* ({ params, payload }) {
        const user = yield* CurrentUser;
        return yield* projects.update(user.id, params.id, payload);
      }),
      remove: Effect.fn(function* ({ params }) {
        const user = yield* CurrentUser;
        yield* projects.remove(user.id, params.id);
      }),
      saveProgress: Effect.fn(function* ({ params, payload }) {
        const user = yield* CurrentUser;
        return yield* projects.saveProgress(user.id, params.id, params.projectPatternId, payload);
      }),
    });
  }),
);

export const ProjectHttpHandlers = ProjectHttpHandlersNoDeps.pipe(
  Layer.provide([ProjectService.layer, AuthenticationLayer]),
);
