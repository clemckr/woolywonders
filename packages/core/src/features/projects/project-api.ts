import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api";

import { Authentication } from "#/core/auth/index.ts";
import { ColorwayNotFound } from "#/features/directory/colorway-model.ts";
import {
  NotAWrittenPattern,
  PatternId,
  PatternNotFound,
} from "#/features/patterns/pattern-model.ts";
import { Page, PageParams } from "#/shared/pagination.ts";

import {
  Progress,
  ProgressSave,
  Project,
  ProjectCreate,
  ProjectId,
  ProjectLimitReached,
  ProjectNameTaken,
  ProjectNotFound,
  ProjectPatternId,
  ProjectPatternNotFound,
  ProjectSummary,
  PatternYarnNotFound,
  StepNotFound,
} from "./project-model.ts";

// `patternId` keeps the Projects holding that Pattern.
export const ProjectListParams = Schema.Struct({
  ...PageParams.fields,
  patternId: Schema.optionalKey(PatternId),
});
export type ProjectListParams = typeof ProjectListParams.Type;

export class ProjectApiGroup extends HttpApiGroup.make("projects")
  .add(
    HttpApiEndpoint.get("list", "/", {
      query: ProjectListParams,
      success: Page(ProjectSummary),
    }),
    HttpApiEndpoint.get("getById", "/:id", {
      params: { id: ProjectId },
      success: Project.json,
      error: ProjectNotFound,
    }),
    HttpApiEndpoint.post("create", "/", {
      payload: ProjectCreate,
      success: Project.json.pipe(HttpApiSchema.status(201)),
      error: [ProjectLimitReached, ProjectNameTaken, PatternNotFound],
    }),
    HttpApiEndpoint.put("update", "/:id", {
      params: { id: ProjectId },
      payload: Project.jsonUpdate,
      success: Project.json,
      error: [
        ProjectNotFound,
        ProjectNameTaken,
        PatternNotFound,
        PatternYarnNotFound,
        ColorwayNotFound,
      ],
    }).annotate(
      OpenApi.Description,
      "Replaces the name and the Project Patterns. Those sent with a known id keep their Progress",
    ),
    HttpApiEndpoint.delete("remove", "/:id", {
      params: { id: ProjectId },
      success: HttpApiSchema.NoContent,
      error: ProjectNotFound,
    }),
    HttpApiEndpoint.put("saveProgress", "/:id/patterns/:projectPatternId/progress", {
      params: { id: ProjectId, projectPatternId: ProjectPatternId },
      payload: ProgressSave,
      success: Progress,
      error: [ProjectPatternNotFound, StepNotFound, NotAWrittenPattern],
    }).annotate(
      OpenApi.Description,
      "Keeps the latest change: an older one than saved writes nothing and gets the saved Progress. A PDF Pattern is only marked done or not: a Step, a repeat other than 1 or a tally is refused",
    ),
  )
  .middleware(Authentication)
  .prefix("/projects")
  .annotateMerge(
    OpenApi.annotations({
      title: "Projects",
      description: "Manage the signed-in user's Projects and their Progress in each Pattern",
    }),
  ) {}
