import { Effect, Schema, Struct } from "effect";
import { Model } from "effect/schema";

import { UserId } from "#/core/auth/index.ts";
import { ColorwayId } from "#/features/directory/colorway-model.ts";
import {
  isUniqueBy,
  MAX_PATTERN_YARNS,
  MAX_SECTION_COUNT,
  PatternId,
  PatternKind,
  PatternYarnId,
  StepId,
} from "#/features/patterns/pattern-model.ts";
import { MAX_COUNT } from "#/features/patterns/step-lexicon.ts";
import { ShortText } from "#/shared/text.ts";

export const ProjectId = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("ProjectId"));
export type ProjectId = typeof ProjectId.Type;

// One Pattern inside a Project. It takes its id from the client, so that it
// keeps its Progress from one save to the next.
export const ProjectPatternId = Schema.String.check(Schema.isUUID()).pipe(
  Schema.brand("ProjectPatternId"),
);
export type ProjectPatternId = typeof ProjectPatternId.Type;

export const MAX_PROJECTS_PER_USER = 1000;
export const MAX_PROJECT_PATTERNS = 50;
export const MAX_TALLY = 999_999;

// Where the user is in one Pattern of a Project. Without a Step it has not
// started, which is the same as being on the first one. `repeat` counts from
// 1 and is not checked against the Step's own, which an edit can lower.
// `piece` is which time the Step's Section is being worked, from 1 to its
// count (Legs × 4), unchecked as well; absent, as earlier clients send it, 1.
export const Progress = Schema.Struct({
  stepId: Schema.OptionFromNullOr(StepId),
  repeat: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: MAX_COUNT })),
  piece: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: MAX_SECTION_COUNT })).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(1)),
  ),
  tally: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: MAX_TALLY })),
  done: Schema.Boolean,
});
export type Progress = typeof Progress.Type;

// Progress as a device saves it, stamped with when it changed there. The server keeps
// the latest change, so a device syncing late cannot undo a newer one made elsewhere.
export const ProgressSave = Schema.Struct({
  ...Progress.fields,
  changedAt: Schema.DateTimeUtcFromMillis,
});
export type ProgressSave = typeof ProgressSave.Type;

// One of the user's own Colorways chosen for a Pattern Yarn.
export const YarnChoice = Schema.Struct({ patternYarnId: PatternYarnId, colorwayId: ColorwayId });
export type YarnChoice = typeof YarnChoice.Type;

// At most one Colorway per Pattern Yarn.
const YarnChoices = Schema.Array(YarnChoice).check(
  Schema.isMaxLength(MAX_PATTERN_YARNS),
  isUniqueBy(({ patternYarnId }) => patternYarnId, "each Pattern Yarn must appear once"),
);

export const ProjectPattern = Schema.Struct({
  id: ProjectPatternId,
  patternId: PatternId,
  patternName: ShortText,
  // A PDF Pattern has no Steps to follow: of its Progress only `done` is saved.
  patternKind: PatternKind,
  progress: Progress,
  yarns: YarnChoices,
});
export type ProjectPattern = typeof ProjectPattern.Type;

// As an update sends it: Progress is saved on its own.
export const ProjectPatternInput = Schema.Struct(
  Struct.pick(ProjectPattern.fields, ["id", "patternId", "yarns"]),
);
export type ProjectPatternInput = typeof ProjectPatternInput.Type;

const ProjectPatternInputs = Schema.Array(ProjectPatternInput).check(
  Schema.isMaxLength(MAX_PROJECT_PATTERNS),
  isUniqueBy(({ id }) => id, "each id must appear once"),
);

// An update replaces the name and the whole list of Project Patterns: those
// sent with a known id keep their Progress, the others start fresh.
export class Project extends Model.Class<Project>("Project")({
  id: Model.UuidV7Insert(ProjectId),
  // The owner is taken from the session, never from the payload, and cannot
  // change after creation.
  userId: Model.FieldOnly(["select", "insert"])(UserId),
  name: ShortText,
  // Rows of their own table in order, joined on every read and synced on
  // update. The same Pattern may appear more than once.
  patterns: Model.Field({
    select: Schema.Array(ProjectPattern),
    json: Schema.Array(ProjectPattern),
    jsonUpdate: ProjectPatternInputs,
  }),
  createdAt: Model.DateTimeInsertFromDate,
  updatedAt: Model.DateTimeUpdateFromDate,
}) {}

// A new Project holds the given Patterns in order, each with fresh Progress
// and no yarn chosen.
export const ProjectCreate = Schema.Struct({
  ...Project.jsonCreate.fields,
  patternIds: Schema.optionalKey(
    Schema.Array(PatternId).check(Schema.isMaxLength(MAX_PROJECT_PATTERNS)),
  ),
});
export type ProjectCreate = typeof ProjectCreate.Type;

// A Project as the rows of a list show it, with how many of its Patterns
// there are and how many are done.
export const ProjectSummary = Schema.Struct({
  ...Struct.pick(Project.json.fields, ["id", "name", "createdAt", "updatedAt"]),
  patternCount: Schema.Int,
  doneCount: Schema.Int,
});
export type ProjectSummary = typeof ProjectSummary.Type;

export class ProjectNotFound extends Schema.TaggedError<ProjectNotFound>()(
  "ProjectNotFound",
  { id: ProjectId },
  { httpApiStatus: 404 },
) {}

export class ProjectLimitReached extends Schema.TaggedError<ProjectLimitReached>()(
  "ProjectLimitReached",
  { limit: Schema.Int },
  { httpApiStatus: 409 },
) {}

export class ProjectNameTaken extends Schema.TaggedError<ProjectNameTaken>()(
  "ProjectNameTaken",
  { name: Schema.String },
  { httpApiStatus: 409 },
) {}

export class ProjectPatternNotFound extends Schema.TaggedError<ProjectPatternNotFound>()(
  "ProjectPatternNotFound",
  { id: ProjectPatternId },
  { httpApiStatus: 404 },
) {}

// The Step is not one of the Project Pattern's Pattern.
export class StepNotFound extends Schema.TaggedError<StepNotFound>()(
  "StepNotFound",
  { id: StepId },
  { httpApiStatus: 404 },
) {}

// The Pattern Yarn is not one of the Project Pattern's Pattern.
export class PatternYarnNotFound extends Schema.TaggedError<PatternYarnNotFound>()(
  "PatternYarnNotFound",
  { id: PatternYarnId },
  { httpApiStatus: 404 },
) {}
