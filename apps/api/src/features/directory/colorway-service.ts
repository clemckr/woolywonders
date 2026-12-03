import type {
  InvalidImage,
  Page,
  PageParams,
  PhotoId,
  StorageQuotaExceeded,
} from "@woolywonders/core";
import type { Cause } from "effect";
import type { SqlError } from "effect/sql";

import {
  Colorway,
  ColorwayId,
  ColorwayLimitReached,
  ColorwayNotFound,
  ColorwayPhotoLimitReached,
  MAX_COLORWAY_PHOTOS,
  MAX_COLORWAYS_PER_YARN,
  MAX_PHOTOS_PER_USER,
  UserId,
  YarnId,
  YarnNotFound,
} from "@woolywonders/core";
import { Context, Effect, Layer, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";

import { DatabaseLayer } from "#/core/database/database-layer.ts";
import {
  checkQuota,
  colorwayPrefix,
  colorwaysWithCatalogPhotos,
  PhotoStore,
} from "#/features/directory/photo-store.ts";

// A colorway with what its row in the list shows.
const ColorwaySummary = Schema.Struct({ colorway: Colorway, skeinCount: Schema.Int });
export type ColorwaySummary = typeof ColorwaySummary.Type;

// Database and encoding failures are unexpected, so they become defects
// and the service interface only exposes domain errors.
const orNotFound =
  (id: ColorwayId) =>
  <A>(self: Effect.Effect<A, Cause.NoSuchElementError | Schema.SchemaError | SqlError.SqlError>) =>
    self.pipe(
      Effect.catchTags({
        NoSuchElementError: () => new ColorwayNotFound({ id }),
        SchemaError: Effect.die,
        SqlError: Effect.die,
      }),
    );

// Colorways are owned through their yarn, and every operation is scoped to
// the yarn's owner in SQL, so a colorway owned by someone else is
// indistinguishable from a missing one. Each photo change is a single guarded
// UPDATE, so concurrent changes cannot overwrite each other, and the keys to
// delete come from that UPDATE. Reads show the catalog colorway's cover photo
// and photos when the colorway has none of its own; changes only touch its
// own.
export class ColorwayService extends Context.Service<
  ColorwayService,
  {
    list(
      userId: UserId,
      yarnId: YarnId | undefined,
      params: PageParams,
    ): Effect.Effect<Page<ColorwaySummary>>;
    findById(userId: UserId, id: ColorwayId): Effect.Effect<Colorway, ColorwayNotFound>;
    create(
      userId: UserId,
      input: typeof Colorway.jsonCreate.Type,
    ): Effect.Effect<Colorway, YarnNotFound | ColorwayLimitReached>;
    update(
      userId: UserId,
      id: ColorwayId,
      input: typeof Colorway.jsonUpdate.Type,
    ): Effect.Effect<Colorway, ColorwayNotFound>;
    remove(userId: UserId, id: ColorwayId): Effect.Effect<void, ColorwayNotFound>;
    setCoverPhoto(
      userId: UserId,
      id: ColorwayId,
      path: string,
    ): Effect.Effect<Colorway, ColorwayNotFound | StorageQuotaExceeded | InvalidImage>;
    removeCoverPhoto(userId: UserId, id: ColorwayId): Effect.Effect<Colorway, ColorwayNotFound>;
    addPhoto(
      userId: UserId,
      id: ColorwayId,
      path: string,
    ): Effect.Effect<
      Colorway,
      ColorwayNotFound | ColorwayPhotoLimitReached | StorageQuotaExceeded | InvalidImage
    >;
    removePhoto(
      userId: UserId,
      id: ColorwayId,
      photoId: PhotoId,
    ): Effect.Effect<Colorway, ColorwayNotFound>;
    // Puts the colorway's own photos, not its cover, in this order. A list
    // that isn't exactly those photos leaves them as they are.
    setPhotoOrder(
      userId: UserId,
      id: ColorwayId,
      order: ReadonlyArray<PhotoId>,
    ): Effect.Effect<Colorway, ColorwayNotFound>;
  }
>()("woolywonders/api/features/directory/ColorwayService") {
  static readonly layerNoDeps = Layer.effect(
    ColorwayService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const photos = yield* PhotoStore;

      const ownedBy = (userId: string) =>
        sql`yarn_id IN (SELECT id FROM yarns WHERE user_id = ${userId})`;

      // The colorways of one yarn or, without one, all the user's.
      const ofYarn = (userId: string, yarnId: string | undefined) =>
        yarnId === undefined
          ? ownedBy(userId)
          : sql.and([sql`yarn_id = ${yarnId}`, ownedBy(userId)]);

      const OwnedColorway = Schema.Struct({ id: ColorwayId, userId: UserId });

      // The colorways of `source` as reads show them.
      const resolved = (source: string) => colorwaysWithCatalogPhotos(sql, source);

      // The id breaks ties between colorways created in the same instant, so
      // pages neither repeat nor skip them.
      const findPageOwned = SqlSchema.findAll({
        Request: Schema.Struct({
          userId: UserId,
          yarnId: Schema.UndefinedOr(YarnId),
          limit: Schema.Int,
          offset: Schema.Int,
        }),
        Result: ColorwaySummary,
        execute: ({ userId, yarnId, limit, offset }) =>
          sql`
            SELECT colorways.*,
              (SELECT count(*)::int FROM skeins WHERE colorway_id = colorways.id) AS skein_count
            FROM (${resolved("colorways")}) AS colorways
            WHERE ${ofYarn(userId, yarnId)}
            ORDER BY created_at DESC, id DESC
            LIMIT ${limit} OFFSET ${offset}
          `.pipe(
            Effect.map((rows) =>
              rows.map((row) => ({ colorway: row, skeinCount: row.skeinCount })),
            ),
          ),
      });

      const countOwned = (userId: UserId, yarnId: YarnId | undefined) =>
        sql<{ readonly count: number }>`
          SELECT count(*)::int AS count FROM colorways
          WHERE ${ofYarn(userId, yarnId)}
        `.pipe(Effect.map(([{ count }]) => count));

      const findOneOwned = SqlSchema.findOne({
        Request: OwnedColorway,
        Result: Colorway,
        execute: ({ id, userId }) =>
          sql`
            SELECT * FROM (${resolved("colorways")}) AS colorways
            WHERE id = ${id} AND ${ownedBy(userId)}
          `,
      });

      const insert = SqlSchema.findOne({
        Request: Colorway.insert,
        Result: Colorway,
        execute: (colorway) => sql`
          WITH inserted AS (INSERT INTO colorways ${sql.insert(colorway)} RETURNING *)
          ${resolved("inserted")}
        `,
      });

      const updateOwned = SqlSchema.findOne({
        Request: Schema.Struct({ userId: UserId, colorway: Colorway.update }),
        Result: Colorway,
        execute: ({ userId, colorway }) => sql`
          WITH updated AS (
            UPDATE colorways SET ${sql.update(colorway, ["id"])}
            WHERE id = ${colorway.id} AND ${ownedBy(userId)}
            RETURNING *
          )
          ${resolved("updated")}
        `,
      });

      const findUsage = SqlSchema.findOne({
        Request: OwnedColorway,
        Result: Schema.Struct({
          photos: Schema.Int,
          hasCover: Schema.Boolean,
          userPhotos: Schema.Int,
        }),
        execute: ({ id, userId }) => sql`
          SELECT jsonb_array_length(photos) AS photos, cover_photo IS NOT NULL AS has_cover,
            ${photos.userPhotoCount(userId)}::int AS user_photos
          FROM colorways WHERE id = ${id} AND ${ownedBy(userId)}
        `,
      });

      const PhotoKey = Schema.Struct({ id: ColorwayId, userId: UserId, key: Schema.String });

      const appendPhoto = SqlSchema.findOne({
        Request: PhotoKey,
        Result: Colorway,
        execute: ({ id, userId, key }) => sql`
          WITH updated AS (
            UPDATE colorways
            SET photos = photos || jsonb_build_array(${key}::text), updated_at = now()
            WHERE id = ${id} AND ${ownedBy(userId)}
              AND jsonb_array_length(photos) < ${MAX_COLORWAY_PHOTOS}
              AND ${photos.userPhotoCount(userId)} < ${MAX_PHOTOS_PER_USER}
            RETURNING *
          )
          ${resolved("updated")}
        `,
      });

      const removePhotoKey = SqlSchema.findOneOption({
        Request: PhotoKey,
        Result: Colorway,
        execute: ({ id, userId, key }) => sql`
          WITH updated AS (
            UPDATE colorways SET photos = photos - ${key}::text, updated_at = now()
            WHERE id = ${id} AND ${ownedBy(userId)} AND photos ? ${key}::text
            RETURNING *
          )
          ${resolved("updated")}
        `,
      });

      const reorderPhotoKeys = SqlSchema.findOneOption({
        Request: Schema.Struct({
          id: ColorwayId,
          userId: UserId,
          keys: Schema.Array(Schema.String),
        }),
        Result: Colorway,
        execute: ({ id, userId, keys }) => sql`
          WITH updated AS (
            UPDATE colorways SET photos = to_jsonb(${keys}::text[]), updated_at = now()
            WHERE id = ${id} AND ${ownedBy(userId)}
              AND jsonb_array_length(photos) = cardinality(${keys}::text[])
              AND photos @> to_jsonb(${keys}::text[])
            RETURNING *
          )
          ${resolved("updated")}
        `,
      });

      // Locking the current row reads the cover being replaced, even when a
      // concurrent change has just committed. Replacing a cover does not
      // count against the quota, adding or removing one does. Only the
      // colorway's own cover is replaced, never the catalog colorway's it may
      // show.
      const replaceCover = SqlSchema.findOne({
        Request: Schema.Struct({
          id: ColorwayId,
          userId: UserId,
          key: Schema.NullOr(Schema.String),
        }),
        Result: Schema.Struct({ colorway: Colorway, previous: Schema.NullOr(Schema.String) }),
        execute: ({ id, userId, key }) =>
          sql`
            WITH updated AS (
              UPDATE colorways SET cover_photo = ${key}, updated_at = now()
              FROM (
                SELECT id, cover_photo FROM colorways
                WHERE id = ${id} AND ${ownedBy(userId)}
                FOR UPDATE
              ) AS previous
              WHERE colorways.id = previous.id
                AND (${key}::text IS NULL OR previous.cover_photo IS NOT NULL
                  OR ${photos.userPhotoCount(userId)} < ${MAX_PHOTOS_PER_USER})
              RETURNING colorways.*, previous.cover_photo AS previous_cover_photo
            )
            SELECT colorway.*, updated.previous_cover_photo
            FROM (${resolved("updated")}) AS colorway JOIN updated USING (id)
          `.pipe(
            Effect.map((rows) =>
              rows.map((row) => ({ colorway: row, previous: row.previousCoverPhoto })),
            ),
          ),
      });

      // The colorway's own photo keys, never the catalog colorway's.
      const deleteOwned = SqlSchema.findOne({
        Request: OwnedColorway,
        Result: Schema.Struct({
          coverPhoto: Schema.NullOr(Schema.String),
          photos: Schema.Array(Schema.String),
        }),
        execute: ({ id, userId }) => sql`
          DELETE FROM colorways WHERE id = ${id} AND ${ownedBy(userId)}
          RETURNING cover_photo, photos
        `,
      });

      // Pre-checks fail fast before an upload; the guarded UPDATE is what
      // enforces the limits.
      const usageOf = (userId: UserId, id: ColorwayId) =>
        findUsage({ id, userId }).pipe(orNotFound(id));

      const list = Effect.fn("ColorwayService.list")(
        (userId: UserId, yarnId: YarnId | undefined, params: PageParams) =>
          Effect.all(
            {
              items: findPageOwned({ userId, yarnId, ...params }),
              total: countOwned(userId, yarnId),
            },
            { concurrency: 2 },
          ).pipe(Effect.orDie),
      );

      const findById = Effect.fn("ColorwayService.findById")((userId: UserId, id: ColorwayId) =>
        findOneOwned({ id, userId }).pipe(orNotFound(id)),
      );

      // Locking the yarn checks its owner and serializes the creates of its
      // colorways, so each one counts the rows committed before it and
      // concurrent creates cannot overshoot the limit.
      const create = Effect.fn("ColorwayService.create")(
        function* (userId: UserId, input: typeof Colorway.jsonCreate.Type) {
          const colorway = yield* Colorway.insert
            .makeEffect({ ...input, coverPhoto: Option.none(), photos: [] })
            .pipe(Effect.orDie);
          return yield* Effect.gen(function* () {
            const yarns = yield* sql`
              SELECT FROM yarns WHERE id = ${input.yarnId} AND user_id = ${userId}
              FOR NO KEY UPDATE
            `;
            if (yarns.length === 0) {
              return yield* new YarnNotFound({ id: input.yarnId });
            }
            const [{ count }] = yield* sql<{ readonly count: number }>`
              SELECT count(*)::int AS count FROM colorways WHERE yarn_id = ${input.yarnId}
            `;
            if (count >= MAX_COLORWAYS_PER_YARN) {
              return yield* new ColorwayLimitReached({ limit: MAX_COLORWAYS_PER_YARN });
            }
            return yield* insert(colorway);
          }).pipe(sql.withTransaction);
        },
        Effect.catchTags({
          NoSuchElementError: Effect.die,
          SqlError: Effect.die,
          SchemaError: Effect.die,
        }),
      );

      const update = Effect.fn("ColorwayService.update")(function* (
        userId: UserId,
        id: ColorwayId,
        input: typeof Colorway.jsonUpdate.Type,
      ) {
        const colorway = yield* Colorway.update.makeEffect({ ...input, id }).pipe(Effect.orDie);
        return yield* updateOwned({ userId, colorway }).pipe(orNotFound(id));
      });

      const remove = Effect.fn("ColorwayService.remove")(function* (
        userId: UserId,
        id: ColorwayId,
      ) {
        const { coverPhoto, photos: keys } = yield* deleteOwned({ id, userId }).pipe(
          orNotFound(id),
        );
        yield* photos.delete(coverPhoto === null ? keys : [coverPhoto, ...keys]);
      }, Effect.uninterruptible);

      // Photo keys sit under the colorway's yarn, which never changes.
      const prefixOf = (userId: UserId, id: ColorwayId) =>
        findById(userId, id).pipe(
          Effect.map((colorway) => colorwayPrefix(userId, colorway.yarnId, id)),
        );

      const setCoverPhoto = Effect.fn("ColorwayService.setCoverPhoto")(function* (
        userId: UserId,
        id: ColorwayId,
        path: string,
      ) {
        const { colorway } = yield* photos.store(
          yield* prefixOf(userId, id),
          path,
          usageOf(userId, id).pipe(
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
        return colorway;
      });

      const removeCoverPhoto = Effect.fn("ColorwayService.removeCoverPhoto")(function* (
        userId: UserId,
        id: ColorwayId,
      ) {
        const { colorway, previous } = yield* replaceCover({ id, userId, key: null }).pipe(
          orNotFound(id),
        );
        yield* photos.delete(previous === null ? [] : [previous]);
        return colorway;
      }, Effect.uninterruptible);

      const addPhoto = Effect.fn("ColorwayService.addPhoto")(function* (
        userId: UserId,
        id: ColorwayId,
        path: string,
      ) {
        return yield* photos.store(
          yield* prefixOf(userId, id),
          path,
          Effect.gen(function* () {
            const usage = yield* usageOf(userId, id);
            if (usage.photos >= MAX_COLORWAY_PHOTOS) {
              return yield* new ColorwayPhotoLimitReached({ id });
            }
            yield* checkQuota(usage.userPhotos);
          }),
          (key) => appendPhoto({ id, userId, key }),
        );
      });

      // Removing a photo that is already gone, or one of the catalog
      // colorway's, returns the colorway unchanged.
      const removePhoto = Effect.fn("ColorwayService.removePhoto")(function* (
        userId: UserId,
        id: ColorwayId,
        photoId: PhotoId,
      ) {
        const key = `${yield* prefixOf(userId, id)}${photoId}`;
        const colorway = yield* removePhotoKey({ id, userId, key }).pipe(Effect.orDie);
        if (Option.isNone(colorway)) {
          return yield* findById(userId, id);
        }
        yield* photos.delete([key]);
        return colorway.value;
      }, Effect.uninterruptible);

      const setPhotoOrder = Effect.fn("ColorwayService.setPhotoOrder")(function* (
        userId: UserId,
        id: ColorwayId,
        order: ReadonlyArray<PhotoId>,
      ) {
        const prefix = yield* prefixOf(userId, id);
        const keys = order.map((photoId) => `${prefix}${photoId}`);
        // A repeated key would pass the containment check below.
        const updated =
          new Set(keys).size === keys.length
            ? yield* reorderPhotoKeys({ id, userId, keys }).pipe(Effect.orDie)
            : Option.none();
        return Option.isSome(updated) ? updated.value : yield* findById(userId, id);
      });

      return ColorwayService.of({
        list,
        findById,
        create,
        update,
        remove,
        setCoverPhoto,
        removeCoverPhoto,
        addPhoto,
        removePhoto,
        setPhotoOrder,
      });
    }),
  );

  static readonly layer = this.layerNoDeps.pipe(Layer.provide([DatabaseLayer, PhotoStore.layer]));
}
