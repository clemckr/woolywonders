import type {
  Page,
  PageParams,
  PatternSummary,
  ResourceId,
  ResourceLink,
  ResourceOrder,
  ShareToken,
  StepId,
} from "@woolywonders/core";
import type { Cause } from "effect";
import type { SqlError, Statement } from "effect/sql";

import {
  FileContentType,
  InvalidFile,
  MAX_FILES_PER_USER,
  MAX_PATTERNS_PER_USER,
  MAX_RESOURCES_PER_PATTERN,
  MyNotes,
  NotAWrittenPattern,
  Pattern,
  PatternId,
  PatternKind,
  PatternLimitReached,
  PatternNotFound,
  Resource,
  ResourceLimitReached,
  ResourceNotFound,
  ShareLinkNotFound,
  StorageQuotaExceeded,
  UserId,
} from "@woolywonders/core";
import { Context, Effect, FileSystem, Layer, Option, Schema, Semaphore, Struct } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { randomBytes, randomUUID } from "node:crypto";

import { DatabaseLayer } from "#/core/database/database-layer.ts";
import { Storage } from "#/core/storage/storage-service.ts";
import {
  fileNameOf,
  patternPrefix,
  shortTextFromFileName,
  sniffContentType,
} from "#/features/patterns/pattern-files.ts";

// Database and encoding failures are unexpected, so they become defects
// and the service interface only exposes domain errors.
const orNotFound =
  (id: PatternId) =>
  <A>(self: Effect.Effect<A, Cause.NoSuchElementError | Schema.SchemaError | SqlError.SqlError>) =>
    self.pipe(
      Effect.catchTags({
        NoSuchElementError: () => new PatternNotFound({ id }),
        SchemaError: Effect.die,
        SqlError: Effect.die,
      }),
    );

const PatternSummaryRow = Schema.Struct(
  Struct.pick(Pattern.fields, ["id", "kind", "name", "owned", "createdAt", "updatedAt"]),
);

// Who may read a pattern: its owner, and the viewers of a Shared Pattern.
// Every read of a Pattern, its PDF, its Resources and their files, and
// putting it in a Project, is scoped by this one condition on a row of
// `patterns`.
export const mayReadPattern = (sql: SqlClient.SqlClient, userId: string, pattern = "patterns") =>
  sql`(${sql(pattern)}.user_id = ${userId} OR ${sql(pattern)}.id IN (
    SELECT pattern_id FROM pattern_viewers WHERE user_id = ${userId}
  ))`;

// A stored file as its endpoint serves it, under the type its first bytes
// had when it was uploaded.
export interface StoredFile {
  readonly bytes: Uint8Array;
  readonly contentType: FileContentType;
  readonly name: string;
}

// A multipart file as the server saved it, with the name it was sent under.
export interface Upload {
  readonly path: string;
  readonly fileName: string;
}

// Each upload holds its file (up to 20 MB) in memory until stored; further
// uploads wait as multipart temp files on disk.
const MAX_CONCURRENT_UPLOADS = 4;

// What an Upload without a name, from a file without a usable one, is called.
const DEFAULT_PDF_PATTERN_NAME = "Untitled pattern";

// Every operation is scoped in SQL to who may read or change the pattern, so
// one that is out of reach is indistinguishable from a missing one. Files
// are uploaded before a row points to them and deleted after it stops, so a
// failure leaves an orphaned object rather than a broken link.
export class PatternService extends Context.Service<
  PatternService,
  {
    list(userId: UserId, params: PageParams): Effect.Effect<Page<PatternSummary>>;
    findById(userId: UserId, id: PatternId): Effect.Effect<Pattern, PatternNotFound>;
    create(
      userId: UserId,
      input: typeof Pattern.jsonCreate.Type,
    ): Effect.Effect<Pattern, PatternLimitReached>;
    update(
      userId: UserId,
      id: PatternId,
      input: typeof Pattern.jsonUpdate.Type,
    ): Effect.Effect<Pattern, PatternNotFound | NotAWrittenPattern>;
    remove(userId: UserId, id: PatternId): Effect.Effect<void, PatternNotFound>;
    findMyNotes(userId: UserId, id: PatternId): Effect.Effect<MyNotes, PatternNotFound>;
    saveMyNotes(
      userId: UserId,
      id: PatternId,
      input: MyNotes,
    ): Effect.Effect<MyNotes, PatternNotFound>;
    // Already shared, the pattern keeps its link.
    share(userId: UserId, id: PatternId): Effect.Effect<Pattern, PatternNotFound>;
    unshare(userId: UserId, id: PatternId): Effect.Effect<void, PatternNotFound>;
    // Makes the user a viewer of the link's pattern, unless they own it.
    openShared(userId: UserId, token: ShareToken): Effect.Effect<Pattern, ShareLinkNotFound>;
    // Creates a PDF Pattern, named after its file unless given a name.
    upload(
      userId: UserId,
      input: Upload & { readonly name?: string },
    ): Effect.Effect<Pattern, PatternLimitReached | StorageQuotaExceeded | InvalidFile>;
    // The PDF of a PDF Pattern; a Written Pattern has none.
    findFile(userId: UserId, id: PatternId): Effect.Effect<StoredFile, PatternNotFound>;
    addLink(
      userId: UserId,
      id: PatternId,
      input: ResourceLink,
    ): Effect.Effect<Resource, PatternNotFound | ResourceLimitReached>;
    // Titled after its file unless given a title.
    addFile(
      userId: UserId,
      id: PatternId,
      input: Upload & { readonly title?: string },
    ): Effect.Effect<
      Resource,
      PatternNotFound | ResourceLimitReached | StorageQuotaExceeded | InvalidFile
    >;
    reorderResources(
      userId: UserId,
      id: PatternId,
      order: ResourceOrder,
    ): Effect.Effect<ReadonlyArray<Resource>, PatternNotFound | ResourceNotFound>;
    renameResource(
      userId: UserId,
      id: PatternId,
      resourceId: ResourceId,
      title: Option.Option<string>,
    ): Effect.Effect<Resource, PatternNotFound | ResourceNotFound>;
    removeResource(
      userId: UserId,
      id: PatternId,
      resourceId: ResourceId,
    ): Effect.Effect<void, PatternNotFound | ResourceNotFound>;
    findResourceFile(
      userId: UserId,
      id: PatternId,
      resourceId: ResourceId,
    ): Effect.Effect<StoredFile, PatternNotFound | ResourceNotFound>;
  }
>()("woolywonders/api/features/patterns/PatternService") {
  static readonly layerNoDeps = Layer.effect(
    PatternService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const storage = yield* Storage;
      const fs = yield* FileSystem.FileSystem;
      const uploads = yield* Semaphore.make(MAX_CONCURRENT_UPLOADS);

      const mayRead = (userId: string, pattern?: string) => mayReadPattern(sql, userId, pattern);

      // Who may change, share or delete a pattern: its owner alone. Every
      // write but My notes, which are the reader's own, is scoped by this one.
      const mayWrite = (userId: string) => sql`patterns.user_id = ${userId}`;

      // A Resource as JSON, from a row of `pattern_resources`. The key of a
      // file never leaves the server.
      const resourceJson = sql`
        jsonb_build_object('id', id, 'title', title) || CASE WHEN file IS NULL
          THEN jsonb_build_object('kind', 'link', 'url', url)
          ELSE jsonb_build_object('kind', 'file', 'contentType', content_type)
        END
      `;

      // The patterns of the `source` table as `userId` reads them, with their
      // yarns and Resources in order, and their sections and steps merged by
      // position into `lines`. Only the owner is told the link's secret.
      const withRows = (source: string, userId: string) => sql`
        SELECT pattern.id, pattern.user_id, pattern.kind, pattern.name, pattern.author_notes,
          pattern.aliases, pattern.created_at, pattern.updated_at,
          pattern.user_id = ${userId} AS owned,
          CASE WHEN pattern.user_id = ${userId} THEN pattern.share_token END AS share_token,
          (
            SELECT coalesce(jsonb_agg(jsonb_build_object(
              'id', id, 'label', label, 'weight', weight, 'color', color
            ) ORDER BY position), '[]')
            FROM pattern_yarns WHERE pattern_id = pattern.id
          ) AS yarns,
          (
            SELECT coalesce(jsonb_agg(line ORDER BY position), '[]')
            FROM (
              SELECT position, jsonb_build_object(
                'kind', 'section', 'id', id, 'title', title, 'count', count,
                -- Only the ids of the pattern's own image Resources, in order.
                'images', (
                  SELECT coalesce(jsonb_agg(image.id ORDER BY image.n), '[]')
                  FROM jsonb_array_elements_text(section.images) WITH ORDINALITY AS image (id, n)
                  WHERE image.id IN (
                    SELECT id::text FROM pattern_resources
                    WHERE pattern_id = pattern.id AND content_type LIKE 'image/%'
                  )
                )
              ) AS line
              FROM pattern_sections AS section WHERE pattern_id = pattern.id
              UNION ALL
              SELECT position,
                jsonb_build_object('kind', 'step', 'id', id, 'text', text, 'repeat', repeat)
              FROM pattern_steps WHERE pattern_id = pattern.id
            ) AS positioned
          ) AS lines,
          (
            SELECT coalesce(jsonb_agg(${resourceJson} ORDER BY position), '[]')
            FROM pattern_resources WHERE pattern_id = pattern.id
          ) AS resources
        FROM ${sql(source)} AS pattern
      `;

      const OwnedPattern = Schema.Struct({ id: PatternId, userId: UserId });

      // The id breaks ties between patterns created in the same instant, so
      // pages neither repeat nor skip them.
      const findPageReadable = SqlSchema.findAll({
        Request: Schema.Struct({ userId: UserId, limit: Schema.Int, offset: Schema.Int }),
        Result: PatternSummaryRow,
        execute: ({ userId, limit, offset }) => sql`
          SELECT id, kind, name, user_id = ${userId} AS owned, created_at, updated_at
          FROM patterns WHERE ${mayRead(userId)}
          ORDER BY created_at DESC, id DESC
          LIMIT ${limit} OFFSET ${offset}
        `,
      });

      const countReadable = (userId: UserId) =>
        sql<{ readonly count: number }>`
          SELECT count(*)::int AS count FROM patterns WHERE ${mayRead(userId)}
        `.pipe(Effect.map(([{ count }]) => count));

      // Limits only count the patterns a user owns, not those shared with them.
      const countOwned = (userId: UserId) =>
        sql<{ readonly count: number }>`
          SELECT count(*)::int AS count FROM patterns WHERE user_id = ${userId}
        `.pipe(Effect.map(([{ count }]) => count));

      const findOneOwned = SqlSchema.findOne({
        Request: OwnedPattern,
        Result: Pattern,
        execute: ({ id, userId }) => sql`
          ${withRows("patterns", userId)} WHERE pattern.id = ${id} AND ${mayRead(userId, "pattern")}
        `,
      });

      // The owner's PDFs and Resource files, to guard the statements that
      // add one. Photos do not count.
      const userFileCount = (userId: string) => sql`
        ((SELECT count(pdf_file) FROM patterns WHERE user_id = ${userId})
        + (SELECT count(file) FROM pattern_resources
          WHERE pattern_id IN (SELECT id FROM patterns WHERE user_id = ${userId})))
      `;

      // Serializes what the owner adds, so each guarded statement counts the
      // rows committed before it and concurrent ones cannot overshoot a limit.
      const lockOwner = (userId: UserId) =>
        sql`SELECT FROM "user" WHERE id = ${userId} FOR NO KEY UPDATE`;

      // Written only while the owner has room for one more pattern and one
      // more file. The values are cast since a SELECT does not type them.
      const insertPdf = SqlSchema.findOne({
        Request: Schema.Struct({ pattern: Pattern.insert, pdfFile: Schema.String }),
        Result: Pattern,
        execute: ({ pattern, pdfFile }) => sql`
          WITH inserted AS (
            INSERT INTO patterns
              (id, user_id, kind, name, author_notes, aliases, pdf_file, created_at, updated_at)
            SELECT ${pattern.id}::uuid, ${pattern.userId}::text, ${pattern.kind}::text,
              ${pattern.name}::text, ${pattern.authorNotes}::text, ${pattern.aliases}::jsonb,
              ${pdfFile}::text, ${pattern.createdAt}::timestamptz, ${pattern.updatedAt}::timestamptz
            WHERE (SELECT count(*) FROM patterns WHERE user_id = ${pattern.userId})
                < ${MAX_PATTERNS_PER_USER}
              AND ${userFileCount(pattern.userId)} < ${MAX_FILES_PER_USER}
            RETURNING *
          )
          ${withRows("inserted", pattern.userId)}
        `,
      });

      const insert = SqlSchema.findOne({
        Request: Pattern.insert,
        Result: Pattern,
        execute: (pattern) => sql`
          WITH inserted AS (INSERT INTO patterns ${sql.insert(pattern)} RETURNING *)
          ${withRows("inserted", pattern.userId)}
        `,
      });

      const updateOwned = SqlSchema.findOne({
        Request: Schema.Struct({ userId: UserId, pattern: Pattern.update }),
        Result: Schema.Struct({ id: PatternId, kind: PatternKind }),
        execute: ({ userId, pattern }) => sql`
          UPDATE patterns SET ${sql.update(pattern, ["id"])}
          WHERE id = ${pattern.id} AND ${mayWrite(userId)}
          RETURNING id, kind
        `,
      });

      const deleteOwned = SqlSchema.findOne({
        Request: OwnedPattern,
        Result: Schema.Struct({ id: PatternId }),
        execute: ({ id, userId }) =>
          sql`DELETE FROM patterns WHERE id = ${id} AND ${mayWrite(userId)} RETURNING id`,
      });

      // Finds nothing when the user may not read the pattern, and no notes
      // when they wrote none.
      const findMyNotesOwned = SqlSchema.findOne({
        Request: OwnedPattern,
        Result: MyNotes,
        execute: ({ id, userId }) => sql`
          SELECT (
            SELECT notes FROM pattern_my_notes
            WHERE user_id = ${userId} AND pattern_id = pattern.id
          ) AS notes
          FROM patterns AS pattern WHERE pattern.id = ${id} AND ${mayRead(userId, "pattern")}
        `,
      });

      // Progress on a Step the save is about to delete moves to the next one
      // kept, in the order before the save, or failing that to the last one
      // kept, on its first Repeat. Without any Step left it has not started.
      const moveProgress = (patternId: PatternId, kept: ReadonlyArray<StepId>) => {
        if (kept.length === 0) {
          return sql`
            UPDATE project_patterns SET step_id = NULL, repeat = 1, piece = 1
            WHERE pattern_id = ${patternId} AND step_id IS NOT NULL
          `;
        }
        const keptSteps = sql`pattern_steps WHERE pattern_id = ${patternId} AND id IN ${sql.in(kept)}`;
        return sql`
          UPDATE project_patterns SET repeat = 1, step_id = coalesce(
            (
              SELECT id FROM ${keptSteps} AND position > (
                SELECT position FROM pattern_steps WHERE id = project_patterns.step_id
              )
              ORDER BY position LIMIT 1
            ),
            (SELECT id FROM ${keptSteps} ORDER BY position DESC LIMIT 1)
          )
          WHERE pattern_id = ${patternId} AND step_id NOT IN ${sql.in(kept)}
        `;
      };

      // Makes the pattern's rows of `table` those given, in two statements:
      // the others are deleted, then all are written at once, a row sent
      // with the same id keeping it. Ids come from the client, so a row of
      // another pattern with a sent id is left untouched and fails the save.
      const syncRows = Effect.fnUntraced(function* (
        table: string,
        patternId: PatternId,
        rows: ReadonlyArray<{ readonly id: string } & Record<string, string | number | null>>,
        columns: Statement.Fragment,
      ) {
        yield* sql`
          DELETE FROM ${sql(table)}
          WHERE ${sql.and([
            sql`pattern_id = ${patternId}`,
            ...(rows.length > 0 ? [sql`id NOT IN ${sql.in(rows.map((row) => row.id))}`] : []),
          ])}
        `;
        if (rows.length === 0) return;
        const written = yield* sql`
          INSERT INTO ${sql(table)} ${sql.insert(rows.map((row) => ({ ...row, patternId })))}
          ON CONFLICT (id) DO UPDATE SET ${columns}
          WHERE ${sql(table)}.pattern_id = excluded.pattern_id
          RETURNING id
        `;
        if (written.length < rows.length) {
          return yield* Effect.die(new Error(`${table} ids belong to another pattern`));
        }
      });

      const list = Effect.fn("PatternService.list")((userId: UserId, params: PageParams) =>
        Effect.all(
          { items: findPageReadable({ userId, ...params }), total: countReadable(userId) },
          { concurrency: 2 },
        ).pipe(Effect.orDie),
      );

      const findById = Effect.fn("PatternService.findById")((userId: UserId, id: PatternId) =>
        findOneOwned({ id, userId }).pipe(orNotFound(id)),
      );

      // Locking the owner serializes their creates, so each one counts the rows
      // committed before it and concurrent creates cannot overshoot the limit.
      const create = Effect.fn("PatternService.create")(
        function* (userId: UserId, input: typeof Pattern.jsonCreate.Type) {
          const pattern = yield* Pattern.insert
            .makeEffect({
              ...input,
              userId,
              kind: "written",
              authorNotes: Option.none(),
              aliases: [],
            })
            .pipe(Effect.orDie);
          return yield* Effect.gen(function* () {
            yield* lockOwner(userId);
            const count = yield* countOwned(userId);
            if (count >= MAX_PATTERNS_PER_USER) {
              return yield* new PatternLimitReached({ limit: MAX_PATTERNS_PER_USER });
            }
            return yield* insert(pattern);
          }).pipe(sql.withTransaction);
        },
        Effect.catchTags({
          NoSuchElementError: Effect.die,
          SqlError: Effect.die,
          SchemaError: Effect.die,
        }),
      );

      // Updating the pattern's own row first checks its owner and serializes
      // concurrent saves of it. A line's index is its position. A PDF Pattern
      // only takes a name and Author notes: anything else undoes the save.
      const update = Effect.fn("PatternService.update")(function* (
        userId: UserId,
        id: PatternId,
        { yarns, lines, ...fields }: typeof Pattern.jsonUpdate.Type,
      ) {
        const pattern = yield* Pattern.update.makeEffect({ ...fields, id }).pipe(Effect.orDie);
        const positioned = lines.map((line, position) => ({ ...line, position }));
        return yield* Effect.gen(function* () {
          const { kind } = yield* updateOwned({ userId, pattern });
          if (kind === "pdf") {
            if (lines.length + yarns.length + fields.aliases.length > 0) {
              return yield* new NotAWrittenPattern({ id });
            }
            return yield* findOneOwned({ id, userId });
          }
          yield* moveProgress(
            id,
            lines.flatMap((line) => (line.kind === "step" ? [line.id] : [])),
          );
          yield* syncRows(
            "pattern_sections",
            id,
            positioned.flatMap((line) =>
              line.kind === "section"
                ? [
                    {
                      id: line.id,
                      position: line.position,
                      title: line.title,
                      count: line.count,
                      // jsonb, written as a JSON string like `aliases`.
                      images: JSON.stringify(line.images),
                    },
                  ]
                : [],
            ),
            sql`position = excluded.position, title = excluded.title,
              count = excluded.count, images = excluded.images`,
          );
          yield* syncRows(
            "pattern_steps",
            id,
            positioned.flatMap((line) =>
              line.kind === "step"
                ? [{ id: line.id, position: line.position, text: line.text, repeat: line.repeat }]
                : [],
            ),
            sql`position = excluded.position, text = excluded.text, repeat = excluded.repeat`,
          );
          yield* syncRows(
            "pattern_yarns",
            id,
            yarns.map(({ color, ...yarn }, position) => ({
              ...yarn,
              position,
              color: Option.getOrNull(color),
            })),
            sql`position = excluded.position, label = excluded.label,
              weight = excluded.weight, color = excluded.color`,
          );
          return yield* findOneOwned({ id, userId });
        }).pipe(
          sql.withTransaction,
          Effect.catchTags({
            NoSuchElementError: () => new PatternNotFound({ id }),
            SchemaError: Effect.die,
            SqlError: Effect.die,
          }),
        );
      });

      // ponytail: a failed delete only logs; sweep the bucket for unreferenced
      // keys if orphans ever cost anything.
      const deleteFiles = (keys: ReadonlyArray<string>) =>
        Effect.forEach(keys, (key) => storage.delete(key), {
          concurrency: "unbounded",
          discard: true,
        }).pipe(Effect.catch((error) => Effect.logWarning("Failed to delete files", error)));

      // The row first, then its PDF and its Resources' files as a whole.
      const remove = Effect.fn("PatternService.remove")(function* (userId: UserId, id: PatternId) {
        yield* deleteOwned({ id, userId }).pipe(orNotFound(id));
        yield* storage
          .deletePrefix(patternPrefix(userId, id))
          .pipe(Effect.catch((error) => Effect.logWarning("Failed to delete files", error)));
      }, Effect.uninterruptible);

      const findMyNotes = Effect.fn("PatternService.findMyNotes")((userId: UserId, id: PatternId) =>
        findMyNotesOwned({ id, userId }).pipe(orNotFound(id)),
      );

      // Notes of a pattern the user may not read are not written, and the
      // read that follows fails.
      const saveMyNotes = Effect.fn("PatternService.saveMyNotes")(function* (
        userId: UserId,
        id: PatternId,
        { notes }: MyNotes,
      ) {
        const text = Option.getOrElse(notes, () => "");
        const write =
          text === ""
            ? sql`DELETE FROM pattern_my_notes WHERE user_id = ${userId} AND pattern_id = ${id}`
            : sql`
                INSERT INTO pattern_my_notes (user_id, pattern_id, notes)
                SELECT ${userId}::text, id, ${text}::text FROM patterns
                WHERE id = ${id} AND ${mayRead(userId)}
                ON CONFLICT (user_id, pattern_id) DO UPDATE SET notes = excluded.notes
              `;
        yield* write.pipe(Effect.orDie);
        return yield* findMyNotesOwned({ id, userId }).pipe(orNotFound(id));
      });

      // Random rather than a UUID: the token is all that protects the link.
      const share = Effect.fn("PatternService.share")(function* (userId: UserId, id: PatternId) {
        const token = randomBytes(32).toString("base64url");
        const shared = yield* sql`
          UPDATE patterns SET share_token = coalesce(share_token, ${token})
          WHERE id = ${id} AND ${mayWrite(userId)}
          RETURNING id
        `.pipe(Effect.orDie);
        if (shared.length === 0) return yield* new PatternNotFound({ id });
        return yield* findOneOwned({ id, userId }).pipe(orNotFound(id));
      });

      // Revoking takes the pattern from its viewers and from their Projects,
      // with its Progress; their My notes stay, for when it is shared with
      // them again. The token is a unique column, so clearing it waits for
      // whoever is opening the link or adding the pattern to a Project, both
      // of which lock its row, and undoes what they wrote.
      const unshare = Effect.fn("PatternService.unshare")(
        function* (userId: UserId, id: PatternId) {
          const revoked = yield* sql`
            UPDATE patterns SET share_token = NULL
            WHERE id = ${id} AND ${mayWrite(userId)}
            RETURNING id
          `;
          if (revoked.length === 0) return yield* new PatternNotFound({ id });
          yield* sql`DELETE FROM pattern_viewers WHERE pattern_id = ${id}`;
          yield* sql`
            DELETE FROM project_patterns
            WHERE pattern_id = ${id}
              AND project_id NOT IN (SELECT id FROM projects WHERE user_id = ${userId})
          `;
        },
        sql.withTransaction,
        Effect.catchTag("SqlError", Effect.die),
      );

      // Locking the pattern makes a link being revoked either gone by now or
      // revoked after the viewer is written, which then deletes them.
      const openShared = Effect.fn("PatternService.openShared")(
        function* (userId: UserId, token: ShareToken) {
          const [shared] = yield* sql<{ readonly id: PatternId; readonly userId: string }>`
            SELECT id, user_id FROM patterns WHERE share_token = ${token} FOR KEY SHARE
          `;
          if (!shared) return yield* new ShareLinkNotFound();
          if (shared.userId !== userId) {
            yield* sql`
              INSERT INTO pattern_viewers (pattern_id, user_id) VALUES (${shared.id}, ${userId})
              ON CONFLICT DO NOTHING
            `;
          }
          return yield* findOneOwned({ id: shared.id, userId });
        },
        sql.withTransaction,
        Effect.catchTags({
          NoSuchElementError: Effect.die,
          SchemaError: Effect.die,
          SqlError: Effect.die,
        }),
      );

      // Checks `check`, reads the upload, uploads it under `prefix` when its
      // first bytes are of an `expected` type, and runs `write`, the guarded
      // statement that stores its key. When the guard rejects it, the upload
      // is deleted and `check` says why. Uploading and writing run
      // uninterruptibly, so a client disconnecting in between cannot orphan
      // the object; storage timeouts still apply. Files are stored as sent.
      const storeFile = Effect.fnUntraced(function* <A, E>(
        prefix: string,
        path: string,
        expected: ReadonlyArray<FileContentType>,
        check: Effect.Effect<void, E>,
        write: (
          key: string,
          contentType: FileContentType,
        ) => Effect.Effect<A, Cause.NoSuchElementError | Schema.SchemaError | SqlError.SqlError>,
      ) {
        yield* check;
        const bytes = yield* fs.readFile(path).pipe(Effect.orDie);
        const contentType = sniffContentType(bytes);
        if (contentType === undefined || !expected.includes(contentType)) {
          return yield* new InvalidFile({ expected });
        }
        const key = `${prefix}${randomUUID()}`;
        return yield* storage.put(key, bytes, contentType).pipe(
          Effect.orDie,
          Effect.andThen(write(key, contentType).pipe(Effect.onError(() => deleteFiles([key])))),
          Effect.catchTags({
            NoSuchElementError: () =>
              check.pipe(
                // Room was freed in between: the quota is the likeliest reason.
                Effect.andThen(
                  Effect.fail(new StorageQuotaExceeded({ limit: MAX_FILES_PER_USER })),
                ),
              ),
            SchemaError: Effect.die,
            SqlError: Effect.die,
          }),
          Effect.uninterruptible,
        );
      }, Semaphore.withPermit(uploads));

      // Fails fast before an upload, and says why a guarded insert wrote
      // nothing; the guard is what enforces the limits.
      const checkUpload = (userId: UserId) =>
        sql<{ readonly patterns: number; readonly files: number }>`
          SELECT (SELECT count(*) FROM patterns WHERE user_id = ${userId})::int AS patterns,
            ${userFileCount(userId)}::int AS files
        `.pipe(
          Effect.orDie,
          Effect.flatMap(
            ([usage]): Effect.Effect<void, PatternLimitReached | StorageQuotaExceeded> => {
              if (usage.patterns >= MAX_PATTERNS_PER_USER) {
                return Effect.fail(new PatternLimitReached({ limit: MAX_PATTERNS_PER_USER }));
              }
              if (usage.files >= MAX_FILES_PER_USER) {
                return Effect.fail(new StorageQuotaExceeded({ limit: MAX_FILES_PER_USER }));
              }
              return Effect.void;
            },
          ),
        );

      const upload = Effect.fn("PatternService.upload")(function* (
        userId: UserId,
        { path, fileName, name }: Upload & { readonly name?: string },
      ) {
        const pattern = yield* Pattern.insert
          .makeEffect({
            name:
              name ??
              Option.getOrElse(
                shortTextFromFileName(fileName.replace(/\.pdf$/i, "")),
                () => DEFAULT_PDF_PATTERN_NAME,
              ),
            userId,
            kind: "pdf",
            authorNotes: Option.none(),
            aliases: [],
          })
          .pipe(Effect.orDie);
        return yield* storeFile(
          patternPrefix(userId, pattern.id),
          path,
          ["application/pdf"],
          checkUpload(userId),
          (key) =>
            lockOwner(userId).pipe(
              Effect.andThen(insertPdf({ pattern, pdfFile: key })),
              sql.withTransaction,
            ),
        );
      });

      const findFile = Effect.fn("PatternService.findFile")(function* (
        userId: UserId,
        id: PatternId,
      ) {
        const [found] = yield* sql<{ readonly pdfFile: string; readonly name: string }>`
          SELECT pdf_file, name FROM patterns
          WHERE id = ${id} AND ${mayRead(userId)} AND pdf_file IS NOT NULL
        `.pipe(Effect.orDie);
        if (!found) return yield* new PatternNotFound({ id });
        const contentType = "application/pdf";
        return {
          bytes: yield* storage.get(found.pdfFile).pipe(Effect.orDie),
          contentType,
          name: fileNameOf(found.name, contentType),
        } satisfies StoredFile;
      });

      // Why a statement on a Resource touched nothing: the user `may` not
      // reach its pattern, or the pattern has no such Resource.
      const resourceMissing = (
        may: Statement.Fragment,
        id: PatternId,
        resourceId: ResourceId,
      ): Effect.Effect<never, PatternNotFound | ResourceNotFound> =>
        sql`SELECT FROM patterns WHERE id = ${id} AND ${may}`.pipe(
          Effect.orDie,
          Effect.flatMap((rows) =>
            Effect.fail(
              rows.length === 0
                ? new PatternNotFound({ id })
                : new ResourceNotFound({ id: resourceId }),
            ),
          ),
        );

      const ResourceRow = Schema.Struct({ resource: Resource });

      // Added last, only to a pattern the user may change, while it has room
      // for one more Resource and, for a file, its owner for one more file.
      const insertResource = SqlSchema.findOne({
        Request: Schema.Struct({
          userId: UserId,
          patternId: PatternId,
          title: Schema.NullOr(Schema.String),
          url: Schema.NullOr(Schema.String),
          file: Schema.NullOr(Schema.String),
          contentType: Schema.NullOr(FileContentType),
        }),
        Result: ResourceRow,
        execute: ({ userId, patternId, title, url, file, contentType }) => sql`
          INSERT INTO pattern_resources (id, pattern_id, position, title, url, file, content_type)
          SELECT ${randomUUID()}::uuid, patterns.id,
            coalesce(
              (SELECT max(position) + 1 FROM pattern_resources WHERE pattern_id = patterns.id), 0
            ),
            ${title}::text, ${url}::text, ${file}::text, ${contentType}::text
          FROM patterns
          WHERE patterns.id = ${patternId} AND ${mayWrite(userId)}
            AND (SELECT count(*) FROM pattern_resources WHERE pattern_id = patterns.id)
              < ${MAX_RESOURCES_PER_PATTERN}
            AND (${file}::text IS NULL OR ${userFileCount(userId)} < ${MAX_FILES_PER_USER})
          RETURNING ${resourceJson} AS resource
        `,
      });

      // Fails fast before an upload, and says why a guarded insert wrote
      // nothing; the guard is what enforces the limits.
      const checkResource = (userId: UserId, id: PatternId, withFile: boolean) =>
        sql<{ readonly resources: number; readonly files: number }>`
          SELECT
            (SELECT count(*) FROM pattern_resources WHERE pattern_id = patterns.id)::int
              AS resources,
            ${userFileCount(userId)}::int AS files
          FROM patterns WHERE id = ${id} AND ${mayWrite(userId)}
        `.pipe(
          Effect.orDie,
          Effect.flatMap(
            ([usage]): Effect.Effect<
              void,
              PatternNotFound | ResourceLimitReached | StorageQuotaExceeded
            > => {
              if (!usage) return Effect.fail(new PatternNotFound({ id }));
              if (usage.resources >= MAX_RESOURCES_PER_PATTERN) {
                return Effect.fail(new ResourceLimitReached({ limit: MAX_RESOURCES_PER_PATTERN }));
              }
              if (withFile && usage.files >= MAX_FILES_PER_USER) {
                return Effect.fail(new StorageQuotaExceeded({ limit: MAX_FILES_PER_USER }));
              }
              return Effect.void;
            },
          ),
        );

      const addLink = Effect.fn("PatternService.addLink")(function* (
        userId: UserId,
        id: PatternId,
        { url, title }: ResourceLink,
      ) {
        const { resource } = yield* lockOwner(userId).pipe(
          Effect.andThen(
            insertResource({
              userId,
              patternId: id,
              title: Option.getOrNull(title),
              url,
              file: null,
              contentType: null,
            }),
          ),
          sql.withTransaction,
          Effect.catchTags({
            NoSuchElementError: () =>
              checkResource(userId, id, false).pipe(
                // Only a file counts against the quota.
                Effect.catchTag("StorageQuotaExceeded", Effect.die),
                // Room was freed in between.
                Effect.andThen(
                  Effect.fail(new ResourceLimitReached({ limit: MAX_RESOURCES_PER_PATTERN })),
                ),
              ),
            SchemaError: Effect.die,
            SqlError: Effect.die,
          }),
        );
        return resource;
      });

      const addFile = Effect.fn("PatternService.addFile")(function* (
        userId: UserId,
        id: PatternId,
        { path, fileName, title }: Upload & { readonly title?: string },
      ) {
        const { resource } = yield* storeFile(
          patternPrefix(userId, id),
          path,
          FileContentType.literals,
          checkResource(userId, id, true),
          (key, contentType) =>
            lockOwner(userId).pipe(
              Effect.andThen(
                insertResource({
                  userId,
                  patternId: id,
                  title: title ?? Option.getOrNull(shortTextFromFileName(fileName)),
                  url: null,
                  file: key,
                  contentType,
                }),
              ),
              sql.withTransaction,
            ),
        );
        return resource;
      });

      const findResources = SqlSchema.findAll({
        Request: PatternId,
        Result: ResourceRow,
        execute: (id) => sql`
          SELECT ${resourceJson} AS resource FROM pattern_resources
          WHERE pattern_id = ${id} ORDER BY position
        `,
      });

      // `ids` must be the pattern's Resources, all of them: the lock keeps
      // one from being added in between. An id's index is its position.
      const reorderResources = Effect.fn("PatternService.reorderResources")(
        function* (userId: UserId, id: PatternId, { ids }: ResourceOrder) {
          return yield* Effect.gen(function* () {
            yield* lockOwner(userId);
            const current = yield* sql<{ readonly id: ResourceId }>`
              SELECT id FROM pattern_resources
              WHERE pattern_id IN (SELECT id FROM patterns WHERE id = ${id} AND ${mayWrite(userId)})
              ORDER BY position
            `;
            const known = new Set(current.map((resource) => resource.id));
            const sent = new Set(ids);
            const stray =
              ids.find((sentId) => !known.has(sentId)) ??
              current.find((resource) => !sent.has(resource.id))?.id;
            if (stray !== undefined) return yield* resourceMissing(mayWrite(userId), id, stray);
            if (ids.length === 0) {
              yield* sql`SELECT FROM patterns WHERE id = ${id} AND ${mayWrite(userId)}`.pipe(
                Effect.flatMap((rows) =>
                  rows.length === 0 ? Effect.fail(new PatternNotFound({ id })) : Effect.void,
                ),
              );
              return [];
            }
            // A JSON string, since the driver cannot bind arrays.
            yield* sql`
              UPDATE pattern_resources SET position = ordered.position
              FROM jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)
                WITH ORDINALITY AS ordered (id, position)
              WHERE pattern_resources.id = ordered.id::uuid AND pattern_id = ${id}
            `;
            const rows = yield* findResources(id);
            return rows.map((row) => row.resource);
          }).pipe(sql.withTransaction);
        },
        Effect.catchTags({ SchemaError: Effect.die, SqlError: Effect.die }),
      );

      const renameResource = Effect.fn("PatternService.renameResource")(function* (
        userId: UserId,
        id: PatternId,
        resourceId: ResourceId,
        title: Option.Option<string>,
      ) {
        const [renamed] = yield* sql`
          UPDATE pattern_resources SET title = ${Option.getOrNull(title)}
          WHERE id = ${resourceId} AND pattern_id = ${id}
            AND pattern_id IN (SELECT id FROM patterns WHERE ${mayWrite(userId)})
          RETURNING ${resourceJson} AS resource
        `.pipe(Effect.flatMap(Schema.decodeUnknownEffect(Schema.Array(ResourceRow))), Effect.orDie);
        if (!renamed) return yield* resourceMissing(mayWrite(userId), id, resourceId);
        return renamed.resource;
      });

      // The row first, then its file.
      const removeResource = Effect.fn("PatternService.removeResource")(function* (
        userId: UserId,
        id: PatternId,
        resourceId: ResourceId,
      ) {
        const [removed] = yield* sql<{ readonly file: string | null }>`
            DELETE FROM pattern_resources
            WHERE id = ${resourceId} AND pattern_id = ${id}
              AND pattern_id IN (SELECT id FROM patterns WHERE ${mayWrite(userId)})
            RETURNING file
          `.pipe(Effect.orDie);
        if (!removed) return yield* resourceMissing(mayWrite(userId), id, resourceId);
        yield* deleteFiles(removed.file === null ? [] : [removed.file]);
      }, Effect.uninterruptible);

      // A link has no file.
      const findResourceFile = Effect.fn("PatternService.findResourceFile")(function* (
        userId: UserId,
        id: PatternId,
        resourceId: ResourceId,
      ) {
        const [found] = yield* sql`
          SELECT file, content_type, title FROM pattern_resources
          WHERE id = ${resourceId} AND pattern_id = ${id} AND file IS NOT NULL
            AND pattern_id IN (SELECT id FROM patterns WHERE ${mayRead(userId)})
        `.pipe(
          Effect.flatMap(
            Schema.decodeUnknownEffect(
              Schema.Array(
                Schema.Struct({
                  file: Schema.String,
                  contentType: FileContentType,
                  title: Schema.NullOr(Schema.String),
                }),
              ),
            ),
          ),
          Effect.orDie,
        );
        if (!found) return yield* resourceMissing(mayRead(userId), id, resourceId);
        return {
          bytes: yield* storage.get(found.file).pipe(Effect.orDie),
          contentType: found.contentType,
          name: fileNameOf(found.title ?? "resource", found.contentType),
        } satisfies StoredFile;
      });

      return PatternService.of({
        upload,
        findFile,
        addLink,
        addFile,
        reorderResources,
        renameResource,
        removeResource,
        findResourceFile,
        list,
        findById,
        create,
        update,
        remove,
        findMyNotes,
        saveMyNotes,
        share,
        unshare,
        openShared,
      });
    }),
  );

  static readonly layer = this.layerNoDeps.pipe(Layer.provide(DatabaseLayer));
}
