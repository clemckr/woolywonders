import type {
  BrandId,
  BrandLimitReached,
  Colorway,
  ColorwayLimitReached,
  FullYarnPayload,
  InvalidImage,
  Page,
  StorageQuotaExceeded,
} from "@woolywonders/core";
import type { Cause } from "effect";
import type { SqlError, Statement } from "effect/sql";

import {
  BrandNotFound,
  ColorChip,
  ColorwayId,
  ColorwayNotFound,
  MAX_PHOTOS_PER_USER,
  MAX_YARNS_PER_USER,
  UserId,
  Yarn,
  YarnId,
  YarnLimitReached,
  YarnListParams,
  YarnNotFound,
} from "@woolywonders/core";
import { Context, Effect, Layer, Option, Predicate, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";

import { DatabaseLayer } from "#/core/database/database-layer.ts";
import { BrandService } from "#/features/directory/brand-service.ts";
import { ColorwayService } from "#/features/directory/colorway-service.ts";
import {
  checkQuota,
  colorwayPrefix,
  PhotoStore,
  yarnPrefix,
  yarnsWithCatalogPhotos,
} from "#/features/directory/photo-store.ts";

// A yarn with what its row in the list shows.
const YarnSummary = Schema.Struct({
  yarn: Yarn,
  brandName: Schema.String,
  colorwayCount: Schema.Int,
  colorChips: Schema.Array(ColorChip),
  skeinCount: Schema.Int,
  matchedColorwayIds: Schema.Array(ColorwayId),
});
export type YarnSummary = typeof YarnSummary.Type;

// Database and encoding failures are unexpected, so they become defects
// and the service interface only exposes domain errors.
const orNotFound =
  (id: YarnId) =>
  <A>(self: Effect.Effect<A, Cause.NoSuchElementError | Schema.SchemaError | SqlError.SqlError>) =>
    self.pipe(
      Effect.catchTags({
        NoSuchElementError: () => new YarnNotFound({ id }),
        SchemaError: Effect.die,
        SqlError: Effect.die,
      }),
    );

// The composite foreign key rejects a brand the owner does not own.
const brandNotFoundOrDie = (id: BrandId) => (error: SqlError.SqlError) =>
  error.reason._tag === "ConstraintError"
    ? Effect.fail(new BrandNotFound({ id }))
    : Effect.die(error);

// Every operation is scoped to the owner in SQL, so a yarn owned by someone
// else is indistinguishable from a missing one. Each cover change is a single
// guarded UPDATE, so concurrent changes cannot overwrite each other, and the
// key to delete comes from that UPDATE. Reads show the catalog yarn's cover
// photo when the yarn has none of its own; changes only touch its own.
export class YarnService extends Context.Service<
  YarnService,
  {
    list(userId: UserId, params: YarnListParams): Effect.Effect<Page<YarnSummary>>;
    findById(userId: UserId, id: YarnId): Effect.Effect<Yarn, YarnNotFound>;
    create(
      userId: UserId,
      input: typeof Yarn.jsonCreate.Type,
    ): Effect.Effect<Yarn, YarnLimitReached | BrandNotFound>;
    update(
      userId: UserId,
      id: YarnId,
      input: typeof Yarn.jsonUpdate.Type,
    ): Effect.Effect<Yarn, YarnNotFound | BrandNotFound>;
    // Deletes the yarn's colorways too.
    remove(userId: UserId, id: YarnId): Effect.Effect<void, YarnNotFound>;
    setCoverPhoto(
      userId: UserId,
      id: YarnId,
      path: string,
    ): Effect.Effect<Yarn, YarnNotFound | StorageQuotaExceeded | InvalidImage>;
    removeCoverPhoto(userId: UserId, id: YarnId): Effect.Effect<Yarn, YarnNotFound>;
    // Creates the yarn when `id` is undefined. Colorways come back in payload
    // order.
    save(
      userId: UserId,
      id: YarnId | undefined,
      input: typeof FullYarnPayload.Type,
    ): Effect.Effect<
      { readonly yarn: Yarn; readonly colorways: ReadonlyArray<Colorway> },
      YarnNotFound | YarnLimitReached | BrandLimitReached | ColorwayLimitReached | ColorwayNotFound
    >;
  }
>()("woolywonders/api/features/directory/YarnService") {
  static readonly layerNoDeps = Layer.effect(
    YarnService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const photos = yield* PhotoStore;
      const brands = yield* BrandService;
      const colorways = yield* ColorwayService;

      const OwnedYarn = Schema.Struct({ id: YarnId, userId: UserId });

      const ListRequest = Schema.Struct({
        ...YarnListParams.fields,
        userId: UserId,
        limit: Schema.Int,
        offset: Schema.Int,
      });
      type ListFilters = Omit<typeof ListRequest.Encoded, "limit" | "offset">;

      // The conditions on `yarns` joined with `brands`, and on `colorways` for
      // the colorways that match. Absent filters add none.
      // ponytail: search scans the owner's rows, add a pg_trgm index on an
      // immutable unaccent wrapper if 1000-yarn directories get slow.
      const filters = (params: ListFilters) => {
        // A backslash escapes the LIKE wildcards typed in the search.
        const pattern = `%${params.q?.replace(/[\\%_]/g, "\\$&")}%`;
        const matches = (column: Statement.Fragment) =>
          sql`unaccent(${column}) ILIKE unaccent(${pattern})`;
        const textMatch =
          params.q === undefined
            ? undefined
            : sql`(${matches(sql`colorways.name`)} OR ${matches(sql`colorways.notes`)})`;
        const familyMatch =
          params.colorFamily === undefined
            ? undefined
            : sql`colorways.color_family IN ${sql.in(params.colorFamily)}`;
        const anyColorway = (clause: Statement.Fragment) =>
          sql`EXISTS (SELECT FROM colorways WHERE yarn_id = yarns.id AND ${clause})`;
        const hasSkeins = sql`EXISTS (
          SELECT FROM colorways JOIN skeins ON skeins.colorway_id = colorways.id
          WHERE colorways.yarn_id = yarns.id
        )`;
        const colorwayMatches = [textMatch, familyMatch].filter(Predicate.isNotUndefined);
        return {
          yarn: sql.and(
            [
              sql`yarns.user_id = ${params.userId}`,
              textMatch &&
                sql`(${matches(sql`yarns.name`)} OR ${matches(sql`brands.name`)}
                  OR ${matches(sql`yarns.notes`)} OR ${anyColorway(textMatch)})`,
              params.brandId && sql`yarns.brand_id IN ${sql.in(params.brandId)}`,
              params.weight && sql`yarns.weight IN ${sql.in(params.weight)}`,
              params.fiber &&
                sql`EXISTS (
                  SELECT FROM jsonb_array_elements(yarns.composition) AS entry
                  WHERE entry->>'fiber' IN ${sql.in(params.fiber)}
                )`,
              familyMatch && anyColorway(familyMatch),
              params.stock === "owned" ? hasSkeins : undefined,
              params.stock === "none" ? sql`NOT ${hasSkeins}` : undefined,
            ].filter(Predicate.isNotUndefined),
          ),
          colorway: colorwayMatches.length > 0 ? sql.or(colorwayMatches) : sql`false`,
        };
      };

      // The id breaks ties between yarns of the same name, so pages neither
      // repeat nor skip them. Color chips follow the colorways' list order.
      const findPageOwned = SqlSchema.findAll({
        Request: ListRequest,
        Result: YarnSummary,
        execute: ({ limit, offset, ...params }) => {
          const where = filters(params);
          return sql`
            SELECT yarns.*, brands.name AS brand_name,
              (SELECT count(*)::int FROM colorways WHERE yarn_id = yarns.id) AS colorway_count,
              (
                SELECT coalesce(
                  json_agg(
                    json_build_object('colorFamily', color_family, 'exactColor', exact_color)
                    ORDER BY created_at DESC, id DESC
                  ),
                  '[]'
                )
                FROM colorways WHERE yarn_id = yarns.id
              ) AS color_chips,
              (
                SELECT count(*)::int FROM colorways JOIN skeins ON skeins.colorway_id = colorways.id
                WHERE colorways.yarn_id = yarns.id
              ) AS skein_count,
              (
                SELECT coalesce(json_agg(id ORDER BY created_at DESC, id DESC), '[]')
                FROM colorways WHERE yarn_id = yarns.id AND ${where.colorway}
              ) AS matched_colorway_ids
            FROM (${yarnsWithCatalogPhotos(sql, "yarns")}) AS yarns
            JOIN brands ON brands.id = yarns.brand_id
            WHERE ${where.yarn}
            ORDER BY brands.name, yarns.name, yarns.id
            LIMIT ${limit} OFFSET ${offset}
          `.pipe(
            Effect.map((rows) =>
              rows.map((row) => ({
                yarn: row,
                brandName: row.brandName,
                colorwayCount: row.colorwayCount,
                colorChips: row.colorChips,
                skeinCount: row.skeinCount,
                matchedColorwayIds: row.matchedColorwayIds,
              })),
            ),
          );
        },
      });

      const countOwned = (userId: UserId) =>
        sql<{ readonly count: number }>`
          SELECT count(*)::int AS count FROM yarns WHERE user_id = ${userId}
        `.pipe(Effect.map(([{ count }]) => count));

      const countFiltered = (params: ListFilters) =>
        sql<{ readonly count: number }>`
          SELECT count(*)::int AS count
          FROM yarns JOIN brands ON brands.id = yarns.brand_id
          WHERE ${filters(params).yarn}
        `.pipe(Effect.map(([{ count }]) => count));

      const findOneOwned = SqlSchema.findOne({
        Request: OwnedYarn,
        Result: Yarn,
        execute: ({ id, userId }) =>
          sql`
            SELECT * FROM (${yarnsWithCatalogPhotos(sql, "yarns")}) AS yarns
            WHERE id = ${id} AND user_id = ${userId}
          `,
      });

      const insert = SqlSchema.findOne({
        Request: Yarn.insert,
        Result: Yarn,
        execute: (yarn) => sql`
          WITH inserted AS (INSERT INTO yarns ${sql.insert(yarn)} RETURNING *)
          ${yarnsWithCatalogPhotos(sql, "inserted")}
        `,
      });

      const updateOwned = SqlSchema.findOne({
        Request: Schema.Struct({ userId: UserId, yarn: Yarn.update }),
        Result: Yarn,
        execute: ({ userId, yarn }) => sql`
          WITH updated AS (
            UPDATE yarns SET ${sql.update(yarn, ["id"])}
            WHERE id = ${yarn.id} AND user_id = ${userId}
            RETURNING *
          )
          ${yarnsWithCatalogPhotos(sql, "updated")}
        `,
      });

      // Locking the current row reads the cover being replaced, even when a
      // concurrent change has just committed. Replacing a cover does not
      // count against the quota, adding or removing one does. Only the yarn's
      // own cover is replaced, never the catalog yarn's it may show.
      const replaceCover = SqlSchema.findOne({
        Request: Schema.Struct({ id: YarnId, userId: UserId, key: Schema.NullOr(Schema.String) }),
        Result: Schema.Struct({ yarn: Yarn, previous: Schema.NullOr(Schema.String) }),
        execute: ({ id, userId, key }) =>
          sql`
            WITH updated AS (
              UPDATE yarns SET cover_photo = ${key}, updated_at = now()
              FROM (
                SELECT id, cover_photo FROM yarns
                WHERE id = ${id} AND user_id = ${userId}
                FOR UPDATE
              ) AS previous
              WHERE yarns.id = previous.id
                AND (${key}::text IS NULL OR previous.cover_photo IS NOT NULL
                  OR ${photos.userPhotoCount(userId)} < ${MAX_PHOTOS_PER_USER})
              RETURNING yarns.*, previous.cover_photo AS previous_cover_photo
            )
            SELECT yarn.*, updated.previous_cover_photo
            FROM (${yarnsWithCatalogPhotos(sql, "updated")}) AS yarn JOIN updated USING (id)
          `.pipe(
            Effect.map((rows) =>
              rows.map((row) => ({ yarn: row, previous: row.previousCoverPhoto })),
            ),
          ),
      });

      const deleteOwned = SqlSchema.findOne({
        Request: OwnedYarn,
        Result: Schema.Struct({ id: YarnId }),
        execute: ({ id, userId }) =>
          sql`DELETE FROM yarns WHERE id = ${id} AND user_id = ${userId} RETURNING id`,
      });

      // Fails fast before an upload; the guarded UPDATE is what enforces the
      // quota.
      const findCoverUsage = SqlSchema.findOne({
        Request: OwnedYarn,
        Result: Schema.Struct({ hasCover: Schema.Boolean, userPhotos: Schema.Int }),
        execute: ({ id, userId }) => sql`
          SELECT cover_photo IS NOT NULL AS has_cover,
            ${photos.userPhotoCount(userId)}::int AS user_photos
          FROM yarns WHERE id = ${id} AND user_id = ${userId}
        `,
      });

      const list = Effect.fn("YarnService.list")((userId: UserId, params: YarnListParams) =>
        Effect.all(
          {
            items: findPageOwned({ ...params, userId }),
            total: countFiltered({ ...params, userId }),
          },
          { concurrency: 2 },
        ).pipe(Effect.orDie),
      );

      const findById = Effect.fn("YarnService.findById")((userId: UserId, id: YarnId) =>
        findOneOwned({ id, userId }).pipe(orNotFound(id)),
      );

      // Locking the owner serializes their creates, so each one counts the rows
      // committed before it and concurrent creates cannot overshoot the limit.
      const create = Effect.fn("YarnService.create")(function* (
        userId: UserId,
        input: typeof Yarn.jsonCreate.Type,
      ) {
        const yarn = yield* Yarn.insert
          .makeEffect({ ...input, userId, coverPhoto: Option.none() })
          .pipe(Effect.orDie);
        return yield* Effect.gen(function* () {
          yield* sql`SELECT FROM "user" WHERE id = ${userId} FOR NO KEY UPDATE`;
          const count = yield* countOwned(userId);
          if (count >= MAX_YARNS_PER_USER) {
            return yield* new YarnLimitReached({ limit: MAX_YARNS_PER_USER });
          }
          return yield* insert(yarn);
        }).pipe(
          sql.withTransaction,
          Effect.catchTags({
            SqlError: brandNotFoundOrDie(input.brandId),
            NoSuchElementError: Effect.die,
            SchemaError: Effect.die,
          }),
        );
      });

      const update = Effect.fn("YarnService.update")(function* (
        userId: UserId,
        id: YarnId,
        input: typeof Yarn.jsonUpdate.Type,
      ) {
        const yarn = yield* Yarn.update.makeEffect({ ...input, id }).pipe(Effect.orDie);
        return yield* updateOwned({ userId, yarn }).pipe(
          Effect.catchTags({
            NoSuchElementError: () => new YarnNotFound({ id }),
            SchemaError: Effect.die,
            SqlError: brandNotFoundOrDie(input.brandId),
          }),
        );
      });

      // The colorways go with the yarn in the database, their photos with the
      // yarn's prefix in storage.
      const remove = Effect.fn("YarnService.remove")(function* (userId: UserId, id: YarnId) {
        yield* deleteOwned({ id, userId }).pipe(orNotFound(id));
        yield* photos.deletePrefix(yarnPrefix(userId, id));
      }, Effect.uninterruptible);

      const setCoverPhoto = Effect.fn("YarnService.setCoverPhoto")(function* (
        userId: UserId,
        id: YarnId,
        path: string,
      ) {
        const { yarn } = yield* photos.store(
          yarnPrefix(userId, id),
          path,
          findCoverUsage({ id, userId }).pipe(
            orNotFound(id),
            Effect.flatMap((usage) =>
              usage.hasCover ? Effect.void : checkQuota(usage.userPhotos),
            ),
          ),
          // Inside the upload's uninterruptible region.
          (key) =>
            replaceCover({ id, userId, key }).pipe(
              Effect.tap(({ previous }) => photos.delete(previous === null ? [] : [previous])),
            ),
        );
        return yarn;
      });

      const removeCoverPhoto = Effect.fn("YarnService.removeCoverPhoto")(function* (
        userId: UserId,
        id: YarnId,
      ) {
        const { yarn, previous } = yield* replaceCover({ id, userId, key: null }).pipe(
          orNotFound(id),
        );
        yield* photos.delete(previous === null ? [] : [previous]);
        return yarn;
      }, Effect.uninterruptible);

      const findColorwayIds = SqlSchema.findAll({
        Request: YarnId,
        Result: Schema.Struct({ id: ColorwayId }),
        execute: (yarnId) => sql`SELECT id FROM colorways WHERE yarn_id = ${yarnId}`,
      });

      // One transaction, whose nested service calls run as savepoints on its
      // connection. Removed colorways go before the others are written, so
      // they free room under the colorway limit, and their photos go with
      // their prefix once the transaction has committed, as in `remove`.
      const save = Effect.fn("YarnService.save")(function* (
        userId: UserId,
        id: YarnId | undefined,
        { brandName, colorways: entries, ...fields }: typeof FullYarnPayload.Type,
      ) {
        const saved = yield* Effect.gen(function* () {
          const brand = yield* brands.findOrCreate(userId, brandName);
          const input = { ...fields, brandId: brand.id };
          const write: Effect.Effect<Yarn, YarnNotFound | YarnLimitReached | BrandNotFound> =
            id === undefined ? create(userId, input) : update(userId, id, input);
          // The brand is the owner's.
          const yarn = yield* write.pipe(Effect.catchTag("BrandNotFound", Effect.die));

          const existing = new Set((yield* findColorwayIds(yarn.id)).map((row) => row.id));
          const kept = new Set<ColorwayId>();
          for (const entry of entries) {
            if (entry.id === undefined) continue;
            if (!existing.has(entry.id)) {
              return yield* new ColorwayNotFound({ id: entry.id });
            }
            kept.add(entry.id);
          }
          const removed = [...existing].filter((colorwayId) => !kept.has(colorwayId));
          if (removed.length > 0) {
            yield* sql`DELETE FROM colorways WHERE id IN ${sql.in(removed)}`;
          }

          const written = yield* Effect.forEach(
            entries,
            ({
              id: colorwayId,
              ...colorway
            }): Effect.Effect<Colorway, ColorwayLimitReached | ColorwayNotFound> =>
              colorwayId === undefined
                ? colorways
                    .create(userId, { ...colorway, yarnId: yarn.id })
                    .pipe(Effect.catchTag("YarnNotFound", Effect.die))
                : colorways.update(userId, colorwayId, colorway),
          );
          return { yarn, colorways: written, removed };
        }).pipe(
          sql.withTransaction,
          Effect.catchTags({ SqlError: Effect.die, SchemaError: Effect.die }),
        );
        yield* Effect.forEach(
          saved.removed,
          (colorwayId) => photos.deletePrefix(colorwayPrefix(userId, saved.yarn.id, colorwayId)),
          { discard: true },
        );
        return { yarn: saved.yarn, colorways: saved.colorways };
      }, Effect.uninterruptible);

      return YarnService.of({
        list,
        findById,
        create,
        update,
        remove,
        setCoverPhoto,
        removeCoverPhoto,
        save,
      });
    }),
  );

  static readonly layer = this.layerNoDeps.pipe(
    Layer.provide([DatabaseLayer, PhotoStore.layer, BrandService.layer, ColorwayService.layer]),
  );
}
