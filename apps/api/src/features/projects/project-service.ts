import type {
  Page,
  PatternYarnId,
  ProjectCreate,
  ProjectListParams,
  ProgressSave,
  ProjectPatternInput,
  ProjectSummary,
} from "@woolywonders/core";
import type { Cause } from "effect";
import type { SqlError } from "effect/sql";

import {
  ColorwayNotFound,
  MAX_PROJECTS_PER_USER,
  NotAWrittenPattern,
  PatternId,
  PatternKind,
  PatternNotFound,
  PatternYarnNotFound,
  Progress,
  Project,
  ProjectId,
  ProjectLimitReached,
  ProjectNameTaken,
  ProjectNotFound,
  ProjectPatternId,
  ProjectPatternNotFound,
  StepNotFound,
  UserId,
} from "@woolywonders/core";
import { Context, Effect, Layer, Option, Schema, Struct } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { randomUUID } from "node:crypto";

import { DatabaseLayer } from "#/core/database/database-layer.ts";
import { mayReadPattern } from "#/features/patterns/pattern-service.ts";

// Database and encoding failures are unexpected, so they become defects
// and the service interface only exposes domain errors.
const orNotFound =
  (id: ProjectId) =>
  <A>(self: Effect.Effect<A, Cause.NoSuchElementError | Schema.SchemaError | SqlError.SqlError>) =>
    self.pipe(
      Effect.catchTags({
        NoSuchElementError: () => new ProjectNotFound({ id }),
        SchemaError: Effect.die,
        SqlError: Effect.die,
      }),
    );

// See migration 0012.
const PROJECT_NAME_KEY = "projects_user_id_name_key";

// The `(user_id, lower(name))` index rejects a name the owner already uses,
// in any case.
const nameTakenOrDie = (name: string) => (error: SqlError.SqlError) =>
  error.reason._tag === "UniqueViolation" && error.reason.constraint === PROJECT_NAME_KEY
    ? Effect.fail(new ProjectNameTaken({ name }))
    : Effect.die(error);

const ProjectSummaryRow = Schema.Struct({
  ...Struct.pick(Project.fields, ["id", "name", "createdAt", "updatedAt"]),
  patternCount: Schema.Int,
  doneCount: Schema.Int,
});

// Every operation is scoped to the owner in SQL, so a project owned by
// someone else is indistinguishable from a missing one.
export class ProjectService extends Context.Service<
  ProjectService,
  {
    list(userId: UserId, params: ProjectListParams): Effect.Effect<Page<ProjectSummary>>;
    findById(userId: UserId, id: ProjectId): Effect.Effect<Project, ProjectNotFound>;
    create(
      userId: UserId,
      input: ProjectCreate,
    ): Effect.Effect<Project, ProjectLimitReached | ProjectNameTaken | PatternNotFound>;
    update(
      userId: UserId,
      id: ProjectId,
      input: typeof Project.jsonUpdate.Type,
    ): Effect.Effect<
      Project,
      ProjectNotFound | ProjectNameTaken | PatternNotFound | PatternYarnNotFound | ColorwayNotFound
    >;
    remove(userId: UserId, id: ProjectId): Effect.Effect<void, ProjectNotFound>;
    saveProgress(
      userId: UserId,
      id: ProjectId,
      projectPatternId: ProjectPatternId,
      progress: ProgressSave,
    ): Effect.Effect<Progress, ProjectPatternNotFound | StepNotFound | NotAWrittenPattern>;
  }
>()("woolywonders/api/features/projects/ProjectService") {
  static readonly layerNoDeps = Layer.effect(
    ProjectService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;

      // The projects of the `source` table with their patterns in order, each
      // with its Progress and its yarn choices in the order of the Pattern
      // Yarns.
      const withPatterns = (source: string) => sql`
        SELECT project.*,
          (
            SELECT coalesce(jsonb_agg(jsonb_build_object(
              'id', project_pattern.id,
              'patternId', pattern.id,
              'patternName', pattern.name,
              'patternKind', pattern.kind,
              'progress', jsonb_build_object(
                'stepId', project_pattern.step_id, 'repeat', project_pattern.repeat,
                'piece', project_pattern.piece, 'tally', project_pattern.tally, 'done', project_pattern.done
              ),
              'yarns', (
                SELECT coalesce(jsonb_agg(jsonb_build_object(
                  'patternYarnId', choice.pattern_yarn_id, 'colorwayId', choice.colorway_id
                ) ORDER BY pattern_yarn.position), '[]')
                FROM project_pattern_yarns AS choice
                JOIN pattern_yarns AS pattern_yarn ON pattern_yarn.id = choice.pattern_yarn_id
                WHERE choice.project_pattern_id = project_pattern.id
              )
            ) ORDER BY project_pattern.position), '[]')
            FROM project_patterns AS project_pattern
            JOIN patterns AS pattern ON pattern.id = project_pattern.pattern_id
            WHERE project_pattern.project_id = project.id
          ) AS patterns
        FROM ${sql(source)} AS project
      `;

      const OwnedProject = Schema.Struct({ id: ProjectId, userId: UserId });

      // The owner's projects, or only those holding a pattern.
      const listed = (userId: UserId, patternId: PatternId | undefined) =>
        sql.and([
          sql`project.user_id = ${userId}`,
          ...(patternId === undefined
            ? []
            : [
                sql`project.id IN (
                  SELECT project_id FROM project_patterns WHERE pattern_id = ${patternId}
                )`,
              ]),
        ]);

      // The id breaks ties between projects created in the same instant, so
      // pages neither repeat nor skip them.
      const findPageOwned = (userId: UserId, { patternId, limit, offset }: ProjectListParams) =>
        sql`
          SELECT project.id, project.name, project.created_at, project.updated_at,
            counts.pattern_count, counts.done_count
          FROM projects AS project
          CROSS JOIN LATERAL (
            SELECT count(*)::int AS pattern_count,
              (count(*) FILTER (WHERE done))::int AS done_count
            FROM project_patterns WHERE project_id = project.id
          ) AS counts
          WHERE ${listed(userId, patternId)}
          ORDER BY project.created_at DESC, project.id DESC
          LIMIT ${limit} OFFSET ${offset}
        `.pipe(Effect.flatMap(Schema.decodeUnknownEffect(Schema.Array(ProjectSummaryRow))));

      const countOwned = (userId: UserId, patternId?: PatternId) =>
        sql<{ readonly count: number }>`
          SELECT count(*)::int AS count FROM projects AS project
          WHERE ${listed(userId, patternId)}
        `.pipe(Effect.map(([{ count }]) => count));

      const findOneOwned = SqlSchema.findOne({
        Request: OwnedProject,
        Result: Project,
        execute: ({ id, userId }) => sql`
          ${withPatterns("projects")} WHERE project.id = ${id} AND project.user_id = ${userId}
        `,
      });

      const insert = SqlSchema.findOne({
        Request: Project.insert,
        Result: Schema.Struct({ id: ProjectId }),
        execute: (project) => sql`INSERT INTO projects ${sql.insert(project)} RETURNING id`,
      });

      const updateOwned = SqlSchema.findOne({
        Request: Schema.Struct({ userId: UserId, project: Project.update }),
        Result: Schema.Struct({ id: ProjectId }),
        execute: ({ userId, project }) => sql`
          UPDATE projects SET ${sql.update(project, ["id"])}
          WHERE id = ${project.id} AND user_id = ${userId}
          RETURNING id
        `,
      });

      const deleteOwned = SqlSchema.findOne({
        Request: OwnedProject,
        Result: Schema.Struct({ id: ProjectId }),
        execute: ({ id, userId }) =>
          sql`DELETE FROM projects WHERE id = ${id} AND user_id = ${userId} RETURNING id`,
      });

      const ProgressOf = Schema.Struct({
        userId: UserId,
        id: ProjectId,
        projectPatternId: ProjectPatternId,
      });

      const projectPatternOwned = ({
        userId,
        id,
        projectPatternId,
      }: typeof ProgressOf.Encoded) => sql`
        id = ${projectPatternId} AND project_id = ${id}
        AND project_id IN (SELECT id FROM projects WHERE user_id = ${userId})
      `;

      const ChangeOf = Schema.Struct({
        ...ProgressOf.fields,
        changedAt: Schema.DateTimeUtcFromDate,
      });

      // One statement, as Focus mode saves often: it writes nothing when the
      // Project Pattern is not the user's, its pattern a PDF Pattern, which
      // has no Steps to follow, the Step not one of its pattern, or the saved
      // Progress changed later.
      const updateProgress = SqlSchema.findOne({
        Request: Schema.Struct({ ...ChangeOf.fields, progress: Progress }),
        Result: Progress,
        execute: ({ progress, changedAt, ...owned }) => sql`
          UPDATE project_patterns
          SET ${sql.update({ ...progress, progressChangedAt: changedAt })}
          WHERE ${sql.and([
            projectPatternOwned(owned),
            sql`progress_changed_at <= ${changedAt}`,
            // A PDF Pattern has no Steps: only its done mark is saved.
            ...(progress.stepId === null &&
            progress.repeat === 1 &&
            progress.piece === 1 &&
            progress.tally === 0
              ? []
              : [sql`pattern_id IN (SELECT id FROM patterns WHERE kind = 'written')`]),
            ...(progress.stepId === null
              ? []
              : [
                  sql`EXISTS (
                    SELECT FROM pattern_steps
                    WHERE id = ${progress.stepId} AND pattern_id = project_patterns.pattern_id
                  )`,
                ]),
          ])}
          RETURNING step_id, repeat, piece, tally, done
        `,
      });

      // The saved Progress, whether it changed later than `changedAt`, and
      // its pattern.
      const findProgress = SqlSchema.findAll({
        Request: ChangeOf,
        Result: Schema.Struct({
          ...Progress.fields,
          newer: Schema.Boolean,
          patternId: PatternId,
          patternKind: PatternKind,
        }),
        execute: ({ changedAt, ...owned }) => sql`
          SELECT step_id, repeat, piece, tally, done, progress_changed_at > ${changedAt} AS newer,
            pattern_id,
            (SELECT kind FROM patterns WHERE id = project_patterns.pattern_id) AS pattern_kind
          FROM project_patterns WHERE ${projectPatternOwned(owned)}
        `,
      });

      // Makes the project's patterns those given, a row sent with the same
      // id keeping its Progress, and replaces their yarn choices. Patterns
      // must be readable by the owner, colorways theirs and each Pattern Yarn
      // one of its pattern; locking them keeps them from being deleted before
      // the insert. Patterns are locked first and checked after, so that one
      // whose link is being revoked is either refused or taken out again by
      // the revoke. Ids come from the client, so a row of another project, or of
      // another pattern, with a sent id is left untouched and fails the save.
      const syncPatterns = Effect.fnUntraced(function* (
        userId: UserId,
        projectId: ProjectId,
        patterns: ReadonlyArray<ProjectPatternInput>,
      ) {
        const ids = patterns.map((pattern) => pattern.id);
        yield* sql`
          DELETE FROM project_patterns
          WHERE ${sql.and([
            sql`project_id = ${projectId}`,
            ...(ids.length > 0 ? [sql`id NOT IN ${sql.in(ids)}`] : []),
          ])}
        `;
        if (patterns.length === 0) return;

        const patternIds = [...new Set(patterns.map((pattern) => pattern.patternId))];
        yield* sql`SELECT FROM patterns WHERE id IN ${sql.in(patternIds)} FOR KEY SHARE`;
        const readable = yield* sql<{ readonly id: PatternId }>`
          SELECT id FROM patterns
          WHERE ${mayReadPattern(sql, userId)} AND id IN ${sql.in(patternIds)}
        `;
        const readableIds = new Set(readable.map((pattern) => pattern.id));
        const missing = patternIds.find((id) => !readableIds.has(id));
        if (missing !== undefined) return yield* new PatternNotFound({ id: missing });

        const choices = patterns.flatMap(({ id, patternId, yarns }) =>
          yarns.map((yarn) => ({ ...yarn, projectPatternId: id, patternId })),
        );
        if (choices.length > 0) {
          const yarns = yield* sql<{ readonly id: PatternYarnId; readonly patternId: PatternId }>`
            SELECT id, pattern_id FROM pattern_yarns
            WHERE id IN ${sql.in(choices.map((choice) => choice.patternYarnId))}
            FOR KEY SHARE
          `;
          const patternOf = new Map(yarns.map((yarn) => [yarn.id, yarn.patternId]));
          const stray = choices.find(
            (choice) => patternOf.get(choice.patternYarnId) !== choice.patternId,
          );
          if (stray !== undefined)
            return yield* new PatternYarnNotFound({ id: stray.patternYarnId });

          const colorways = yield* sql<{ readonly id: string }>`
            SELECT id FROM colorways
            WHERE id IN ${sql.in(choices.map((choice) => choice.colorwayId))}
              AND yarn_id IN (SELECT id FROM yarns WHERE user_id = ${userId})
            FOR KEY SHARE
          `;
          const colorwayIds = new Set(colorways.map((colorway) => colorway.id));
          const foreign = choices.find((choice) => !colorwayIds.has(choice.colorwayId));
          if (foreign !== undefined) return yield* new ColorwayNotFound({ id: foreign.colorwayId });
        }

        const written = yield* sql`
          INSERT INTO project_patterns ${sql.insert(
            patterns.map(({ id, patternId }, position) => ({ id, projectId, patternId, position })),
          )}
          ON CONFLICT (id) DO UPDATE SET position = excluded.position
          WHERE project_patterns.project_id = excluded.project_id
            AND project_patterns.pattern_id = excluded.pattern_id
          RETURNING id
        `;
        if (written.length < patterns.length) {
          return yield* Effect.die(new Error("project pattern ids belong to another project"));
        }

        yield* sql`DELETE FROM project_pattern_yarns WHERE project_pattern_id IN ${sql.in(ids)}`;
        if (choices.length === 0) return;
        yield* sql`
          INSERT INTO project_pattern_yarns ${sql.insert(
            choices.map(({ projectPatternId, patternYarnId, colorwayId }) => ({
              projectPatternId,
              patternYarnId,
              colorwayId,
            })),
          )}
        `;
      });

      const list = Effect.fn("ProjectService.list")((userId: UserId, params: ProjectListParams) =>
        Effect.all(
          {
            items: findPageOwned(userId, params),
            total: countOwned(userId, params.patternId),
          },
          { concurrency: 2 },
        ).pipe(Effect.orDie),
      );

      const findById = Effect.fn("ProjectService.findById")((userId: UserId, id: ProjectId) =>
        findOneOwned({ id, userId }).pipe(orNotFound(id)),
      );

      // Locking the owner serializes their creates, so each one counts the rows
      // committed before it and concurrent creates cannot overshoot the limit.
      const create = Effect.fn("ProjectService.create")(
        function* (userId: UserId, { patternIds = [], ...input }: ProjectCreate) {
          const project = yield* Project.insert.makeEffect({ ...input, userId }).pipe(Effect.orDie);
          return yield* Effect.gen(function* () {
            yield* sql`SELECT FROM "user" WHERE id = ${userId} FOR NO KEY UPDATE`;
            const count = yield* countOwned(userId);
            if (count >= MAX_PROJECTS_PER_USER) {
              return yield* new ProjectLimitReached({ limit: MAX_PROJECTS_PER_USER });
            }
            const { id } = yield* insert(project);
            yield* syncPatterns(
              userId,
              id,
              patternIds.map((patternId) => ({
                id: ProjectPatternId.make(randomUUID()),
                patternId,
                yarns: [],
              })),
            );
            return yield* findOneOwned({ id, userId });
          }).pipe(sql.withTransaction, Effect.catchTag("SqlError", nameTakenOrDie(input.name)));
        },
        // No yarn is chosen on create.
        Effect.catchTags({
          NoSuchElementError: Effect.die,
          SchemaError: Effect.die,
          PatternYarnNotFound: Effect.die,
          ColorwayNotFound: Effect.die,
        }),
      );

      // Updating the project's own row first checks its owner and serializes
      // concurrent saves of it. A pattern's index is its position.
      const update = Effect.fn("ProjectService.update")(function* (
        userId: UserId,
        id: ProjectId,
        { patterns, ...fields }: typeof Project.jsonUpdate.Type,
      ) {
        const project = yield* Project.update.makeEffect({ ...fields, id }).pipe(Effect.orDie);
        return yield* Effect.gen(function* () {
          yield* updateOwned({ userId, project });
          yield* syncPatterns(userId, id, patterns);
          return yield* findOneOwned({ id, userId });
        }).pipe(
          sql.withTransaction,
          Effect.catchTags({
            NoSuchElementError: () => new ProjectNotFound({ id }),
            SchemaError: Effect.die,
            SqlError: nameTakenOrDie(fields.name),
          }),
        );
      });

      const remove = Effect.fn("ProjectService.remove")((userId: UserId, id: ProjectId) =>
        deleteOwned({ id, userId }).pipe(Effect.asVoid, orNotFound(id)),
      );

      // Only a save that wrote nothing looks for the reason. One older than the
      // saved Progress gets that Progress back, the latest change winning.
      // ponytail: devices' clocks are trusted; a clock running behind loses its changes.
      const saveProgress = Effect.fn("ProjectService.saveProgress")(
        function* (
          userId: UserId,
          id: ProjectId,
          projectPatternId: ProjectPatternId,
          { changedAt, ...progress }: ProgressSave,
        ) {
          const owned = { userId, id, projectPatternId };
          const saved = yield* updateProgress({ ...owned, changedAt, progress }).pipe(
            Effect.asSome,
            Effect.catchTag("NoSuchElementError", () => Effect.succeedNone),
          );
          if (Option.isSome(saved)) return saved.value;
          const [found] = yield* findProgress({ ...owned, changedAt });
          if (
            found?.patternKind === "pdf" &&
            (Option.isSome(progress.stepId) ||
              progress.repeat !== 1 ||
              progress.piece !== 1 ||
              progress.tally !== 0)
          ) {
            return yield* new NotAWrittenPattern({ id: found.patternId });
          }
          if (found?.newer) return Struct.omit(found, ["newer", "patternId", "patternKind"]);
          if (!found || Option.isNone(progress.stepId)) {
            return yield* new ProjectPatternNotFound({ id: projectPatternId });
          }
          return yield* new StepNotFound({ id: progress.stepId.value });
        },
        Effect.catchTags({ SqlError: Effect.die, SchemaError: Effect.die }),
      );

      return ProjectService.of({ list, findById, create, update, remove, saveProgress });
    }),
  );

  static readonly layer = this.layerNoDeps.pipe(Layer.provide(DatabaseLayer));
}
