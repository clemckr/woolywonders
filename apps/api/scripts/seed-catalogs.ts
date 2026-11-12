// Seeds the catalogs from data/catalogs/*.json, the JSON encoding of the
// catalog models with photos as source URLs.
//
// Photos are downloaded, stored like users' photos (WebP with a thumbnail
// next to it) under `catalogs/<catalogId>/<photoId>`, then the rows are
// upserted by id, so seeding again updates them and only uploads the photos
// no row references yet. Rows missing from the files are left alone, since
// users' imports link to them.
//
// Usage: pnpm catalog:seed
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Catalog, CatalogColorway, CatalogYarn } from "@woolywonders/core";
import { Effect, FileSystem, Layer, Option, Schedule, Schema } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import { SqlClient, SqlSchema } from "effect/sql";
import { createHash } from "node:crypto";
import { join } from "node:path";

import { DatabaseLayer } from "#/core/database/database-layer.ts";
import { ImageProcessor } from "#/core/image/image-processor-service.ts";
import { Storage } from "#/core/storage/storage-service.ts";
import { thumbnailKey } from "#/features/directory/photo-store.ts";

const directory = join(import.meta.dirname, "..", "data/catalogs");

// Downloads wait on decodes, which ImageProcessor already limits.
const MAX_CONCURRENT_PHOTOS = 4;

const CatalogFile = Schema.fromJsonString(
  Schema.Struct({
    catalog: Catalog.json,
    yarns: Schema.Array(CatalogYarn.json),
    colorways: Schema.Array(CatalogColorway.json),
  }),
);

// Cover photos come with a URL only: their id is derived from it, so the same
// photo keeps the same key.
const photoIdOf = (url: string) => {
  const h = createHash("sha1").update(url).digest("hex");
  const variant = ((parseInt(h.charAt(16), 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

const program = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const sql = yield* SqlClient.SqlClient;
  const storage = yield* Storage;
  const images = yield* ImageProcessor;
  const http = (yield* HttpClient.HttpClient).pipe(
    HttpClient.filterStatusOk,
    HttpClient.retryTransient({ schedule: Schedule.exponential(500), times: 3 }),
  );

  const upsertCatalog = SqlSchema.void({
    Request: Catalog.insert,
    execute: (catalog) => sql`
      INSERT INTO catalogs ${sql.insert(catalog)}
      ON CONFLICT (id) DO UPDATE SET name = excluded.name, notes = excluded.notes
    `,
  });

  const upsertYarns = SqlSchema.void({
    Request: Schema.Array(CatalogYarn.insert),
    execute: (yarns) => sql`
      INSERT INTO catalog_yarns ${sql.insert(yarns)}
      ON CONFLICT (id) DO UPDATE SET catalog_id = excluded.catalog_id, name = excluded.name,
        hook_size_mm = excluded.hook_size_mm, weight = excluded.weight,
        weight_grams = excluded.weight_grams,
        length_meters = excluded.length_meters, composition = excluded.composition,
        cover_photo = excluded.cover_photo, notes = excluded.notes
    `,
  });

  const upsertColorways = SqlSchema.void({
    Request: Schema.Array(CatalogColorway.insert),
    execute: (colorways) => sql`
      INSERT INTO catalog_colorways ${sql.insert(colorways)}
      ON CONFLICT (id) DO UPDATE SET yarn_id = excluded.yarn_id, name = excluded.name,
        color_family = excluded.color_family, exact_color = excluded.exact_color,
        cover_photo = excluded.cover_photo, photos = excluded.photos, notes = excluded.notes
    `,
  });

  // ponytail: a photo replaced in a file leaves its old object behind; sweep
  // `catalogs/` for unreferenced keys if that ever costs anything.
  const storedKeys = new Set(
    (yield* sql<{ readonly key: string }>`
      SELECT cover_photo AS key FROM catalog_yarns WHERE cover_photo IS NOT NULL
      UNION SELECT cover_photo FROM catalog_colorways WHERE cover_photo IS NOT NULL
      UNION SELECT jsonb_array_elements_text(photos) FROM catalog_colorways
    `).map(({ key }) => key),
  );

  // A photo that cannot be downloaded or decoded is left out, to be retried
  // by the next seed.
  const store = (key: string, url: string) =>
    Effect.gen(function* () {
      if (storedKeys.has(key)) return true;
      const response = yield* http.get(url);
      const { image, thumbnail } = yield* images.process(
        new Uint8Array(yield* response.arrayBuffer),
      );
      yield* storage.put(key, image, "image/webp");
      yield* storage.put(thumbnailKey(key), thumbnail, "image/webp");
      return true;
    }).pipe(
      Effect.catch((error) =>
        Effect.logWarning(`Skipped photo ${url}`, error).pipe(Effect.as(false)),
      ),
    );

  const seed = Effect.fnUntraced(function* (file: string) {
    const { catalog, yarns, colorways } = yield* fs
      .readFileString(join(directory, file))
      .pipe(Effect.flatMap(Schema.decodeUnknownEffect(CatalogFile)));
    const prefix = `catalogs/${catalog.id}/`;

    const photos = new Map<string, string>();
    const keyOf = (url: string, id = photoIdOf(url)) => {
      const key = `${prefix}${id}`;
      photos.set(key, url);
      return key;
    };
    const yarnRows = yarns.map((yarn) => ({
      ...yarn,
      coverPhoto: Option.map(yarn.coverPhoto, (url) => keyOf(url)),
    }));
    const colorwayRows = colorways.map((colorway) => ({
      ...colorway,
      coverPhoto: Option.map(colorway.coverPhoto, (url) => keyOf(url)),
      photos: colorway.photos.map(({ id, url }) => keyOf(url, id)),
    }));

    let done = 0;
    const stored = new Set(
      (yield* Effect.forEach(
        photos,
        ([key, url]) =>
          store(key, url).pipe(
            Effect.tap(() =>
              ++done % 100 === 0
                ? Effect.log(`${catalog.name}: ${done}/${photos.size} photos`)
                : Effect.void,
            ),
            Effect.map((ok) => (ok ? [key] : [])),
          ),
        { concurrency: MAX_CONCURRENT_PHOTOS },
      )).flat(),
    );
    const ifStored = Option.filter((key: string) => stored.has(key));

    yield* Effect.all([
      upsertCatalog(Catalog.insert.make(catalog)),
      upsertYarns(
        yarnRows.map((yarn) =>
          CatalogYarn.insert.make({ ...yarn, coverPhoto: ifStored(yarn.coverPhoto) }),
        ),
      ),
      upsertColorways(
        colorwayRows.map((colorway) =>
          CatalogColorway.insert.make({
            ...colorway,
            coverPhoto: ifStored(colorway.coverPhoto),
            photos: colorway.photos.filter((key) => stored.has(key)),
          }),
        ),
      ),
    ]).pipe(sql.withTransaction);

    yield* Effect.log(
      `${catalog.name}: ${yarns.length} yarns, ${colorways.length} colorways, ${stored.size}/${photos.size} photos`,
    );
  });

  const files = (yield* fs.readDirectory(directory)).filter((file) => file.endsWith(".json"));
  yield* Effect.forEach(files.toSorted(), seed, { discard: true });
});

program.pipe(
  // oxlint-disable-next-line effecttsgo/strict-effect-provide -- the script's entry point
  Effect.provide(
    Layer.mergeAll(
      DatabaseLayer,
      Storage.layer,
      ImageProcessor.layer,
      FetchHttpClient.layer,
      NodeServices.layer,
    ),
  ),
  NodeRuntime.runMain,
);
