import type { ColorwayId, InvalidImage, UserId, YarnId } from "@woolywonders/core";
import type { Cause, Schema } from "effect";
import type { SqlError, Statement } from "effect/sql";

import { MAX_PHOTOS_PER_USER, PhotoId, StorageQuotaExceeded } from "@woolywonders/core";
import { Context, Effect, FileSystem, Layer, Semaphore } from "effect";
import { SqlClient } from "effect/sql";

import type { ProcessedImage } from "#/core/image/image-processor-service.ts";

import { DatabaseLayer } from "#/core/database/database-layer.ts";
import { ImageProcessor } from "#/core/image/image-processor-service.ts";
import { Storage } from "#/core/storage/storage-service.ts";

// Objects live under their owner's prefix, so deleting an account deletes
// `users/${userId}/` as a whole, and colorway photos under their yarn's, so
// deleting a yarn deletes its colorways' photos with its own.
export const yarnPrefix = (userId: UserId, yarnId: YarnId) => `users/${userId}/yarns/${yarnId}/`;

export const colorwayPrefix = (userId: UserId, yarnId: YarnId, colorwayId: ColorwayId) =>
  `${yarnPrefix(userId, yarnId)}colorways/${colorwayId}/`;

export const photoIdOf = (key: string) => PhotoId.make(key.slice(key.lastIndexOf("/") + 1));

// Every stored photo has a thumbnail next to it, served in lists.
export const thumbnailKey = (key: string) => `${key}-thumbnail`;

// The yarns of `source`, a table or CTE with the columns of `yarns`, showing
// their catalog yarn's cover photo when they have none of their own.
export const yarnsWithCatalogPhotos = (sql: SqlClient.SqlClient, source: string) => sql`
  SELECT y.id, y.user_id, y.brand_id, y.name, y.hook_size_mm, y.weight, y.weight_grams, y.length_meters,
    y.composition, y.notes, y.created_at, y.updated_at,
    coalesce(y.cover_photo, cy.cover_photo) AS cover_photo,
    y.cover_photo IS NULL AND cy.cover_photo IS NOT NULL AS cover_photo_from_catalog
  FROM ${sql(source)} AS y LEFT JOIN catalog_yarns AS cy ON cy.id = y.catalog_yarn_id
`;

// The colorways of `source`, a table or CTE with the columns of `colorways`,
// showing their catalog colorway's cover photo and photos when they have none
// of their own.
export const colorwaysWithCatalogPhotos = (sql: SqlClient.SqlClient, source: string) => sql`
  SELECT c.id, c.yarn_id, c.name, c.color_family, c.exact_color, c.notes,
    c.created_at, c.updated_at,
    coalesce(c.cover_photo, cc.cover_photo) AS cover_photo,
    c.cover_photo IS NULL AND cc.cover_photo IS NOT NULL AS cover_photo_from_catalog,
    CASE WHEN c.photos = '[]' AND cc.photos <> '[]' THEN cc.photos ELSE c.photos END AS photos,
    coalesce(c.photos = '[]' AND cc.photos <> '[]', false) AS photos_from_catalog
  FROM ${sql(source)} AS c
  LEFT JOIN catalog_colorways AS cc ON cc.id = c.catalog_colorway_id
`;

export const checkQuota = (userPhotos: number): Effect.Effect<void, StorageQuotaExceeded> =>
  userPhotos >= MAX_PHOTOS_PER_USER
    ? Effect.fail(new StorageQuotaExceeded({ limit: MAX_PHOTOS_PER_USER }))
    : Effect.void;

// Each upload holds its file (up to 10 MB) and its encoded images in memory
// until stored; further uploads wait as multipart temp files on disk.
const MAX_CONCURRENT_UPLOADS = 8;

// Photos are uploaded before a row points to them and deleted after it stops,
// so a failure leaves an orphaned object rather than a broken link. Writing
// objects and the statement that references them run uninterruptibly, so a
// client disconnecting in between cannot orphan them; storage timeouts still
// apply.
export class PhotoStore extends Context.Service<
  PhotoStore,
  {
    // The user's own yarn covers, colorway covers and colorway photos, to
    // guard the statements that add one. Catalog photos do not count.
    userPhotoCount(userId: string): Statement.Fragment;
    // Runs `check`, uploads the photo under `prefix` and runs `write`, the
    // guarded statement that stores its key. When the guard rejects it, the
    // upload is deleted and `check` says why.
    store<A, E>(
      prefix: string,
      path: string,
      check: Effect.Effect<void, E>,
      write: (
        key: string,
      ) => Effect.Effect<A, Cause.NoSuchElementError | Schema.SchemaError | SqlError.SqlError>,
    ): Effect.Effect<A, E | StorageQuotaExceeded | InvalidImage>;
    delete(keys: ReadonlyArray<string>): Effect.Effect<void>;
    deletePrefix(prefix: string): Effect.Effect<void>;
  }
>()("woolywonders/api/features/directory/PhotoStore") {
  static readonly layerNoDeps = Layer.effect(
    PhotoStore,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const storage = yield* Storage;
      const images = yield* ImageProcessor;
      const fs = yield* FileSystem.FileSystem;
      const uploads = yield* Semaphore.make(MAX_CONCURRENT_UPLOADS);

      // ponytail: the count reads the statement's snapshot, so concurrent
      // uploads to different yarns or colorways can each pass it and
      // overshoot MAX_PHOTOS_PER_USER by the uploads in flight; lock the user
      // row in a transaction first if that ever matters.
      const userPhotoCount = (userId: string) => sql`
        ((SELECT count(cover_photo) FROM yarns WHERE user_id = ${userId})
        + (SELECT count(cover_photo) + coalesce(sum(jsonb_array_length(photos)), 0)
          FROM colorways WHERE yarn_id IN (SELECT id FROM yarns WHERE user_id = ${userId})))
      `;

      const upload = (key: string, { image, thumbnail }: ProcessedImage) =>
        Effect.all(
          [
            storage.put(key, image, "image/webp"),
            storage.put(thumbnailKey(key), thumbnail, "image/webp"),
          ],
          { concurrency: 2, discard: true },
        ).pipe(Effect.orDie);

      // ponytail: a failed delete only logs; sweep the bucket for unreferenced
      // keys if orphans ever cost anything.
      const deleteKeys = (keys: ReadonlyArray<string>) =>
        Effect.forEach(
          keys.flatMap((key) => [key, thumbnailKey(key)]),
          (key) => storage.delete(key),
          { concurrency: "unbounded", discard: true },
        ).pipe(Effect.catch((error) => Effect.logWarning("Failed to delete photos", error)));

      const deletePrefix = (prefix: string) =>
        storage
          .deletePrefix(prefix)
          .pipe(Effect.catch((error) => Effect.logWarning("Failed to delete photos", error)));

      const store = Effect.fnUntraced(function* <A, E>(
        prefix: string,
        path: string,
        check: Effect.Effect<void, E>,
        write: (
          key: string,
        ) => Effect.Effect<A, Cause.NoSuchElementError | Schema.SchemaError | SqlError.SqlError>,
      ) {
        const photo = yield* fs.readFile(path).pipe(Effect.orDie);
        yield* check;
        const processed = yield* images.process(photo);
        const key = `${prefix}${crypto.randomUUID()}`;
        return yield* upload(key, processed).pipe(
          Effect.andThen(write(key)),
          Effect.catchTags({
            NoSuchElementError: () =>
              deleteKeys([key]).pipe(
                Effect.andThen(check),
                // Room was freed in between: the quota is the likeliest reason.
                Effect.andThen(
                  Effect.fail(new StorageQuotaExceeded({ limit: MAX_PHOTOS_PER_USER })),
                ),
              ),
            SchemaError: Effect.die,
            SqlError: Effect.die,
          }),
          Effect.uninterruptible,
        );
      }, Semaphore.withPermit(uploads));

      return PhotoStore.of({ userPhotoCount, store, delete: deleteKeys, deletePrefix });
    }),
  );

  static readonly layer = this.layerNoDeps.pipe(
    Layer.provide([DatabaseLayer, ImageProcessor.layer]),
  );
}
