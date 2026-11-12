import type { BrandId, CatalogColorwayId, Page, PageParams } from "@woolywonders/core";
import type { Statement } from "effect/sql";

import {
  BrandLimitReached,
  Catalog,
  CatalogColorway,
  CatalogId,
  CatalogYarn,
  CatalogYarnId,
  CatalogYarnNotFound,
  ColorChip,
  ColorwayLimitReached,
  MAX_BRANDS_PER_USER,
  MAX_COLORWAYS_PER_YARN,
  MAX_YARNS_PER_USER,
  UserId,
  Yarn,
  YarnId,
  YarnLimitReached,
} from "@woolywonders/core";
import { Context, Effect, Layer, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";

import { DatabaseLayer } from "#/core/database/database-layer.ts";
import { yarnsWithCatalogPhotos } from "#/features/directory/photo-store.ts";

// A catalog with what its row in the list shows.
const CatalogSummary = Schema.Struct({
  catalog: Catalog,
  yarnCount: Schema.Int,
  colorwayCount: Schema.Int,
  colorChips: Schema.Array(ColorChip),
});
export type CatalogSummary = typeof CatalogSummary.Type;

// A catalog yarn with what its row in the list shows, and the user's yarn
// imported from it.
const CatalogYarnSummary = Schema.Struct({
  yarn: CatalogYarn,
  colorwayCount: Schema.Int,
  colorChips: Schema.Array(ColorChip),
  importedYarnId: Schema.OptionFromNullOr(YarnId),
});
export type CatalogYarnSummary = typeof CatalogYarnSummary.Type;

const CatalogColorwaySummary = Schema.Struct({
  colorway: CatalogColorway,
  imported: Schema.Boolean,
});
export type CatalogColorwaySummary = typeof CatalogColorwaySummary.Type;

// The catalogs are shared by everyone; imports add from them to the user's own
// brands, yarns and colorways, which are linked back to them so that
// importing again adds to the same ones. Database and encoding failures are
// unexpected, so they become defects and the service interface only exposes
// domain errors.
export class CatalogService extends Context.Service<
  CatalogService,
  {
    listCatalogs(params: PageParams): Effect.Effect<Page<CatalogSummary>>;
    listYarns(
      userId: UserId,
      catalogId: CatalogId,
      params: PageParams,
    ): Effect.Effect<Page<CatalogYarnSummary>>;
    listColorways(
      userId: UserId,
      id: CatalogYarnId,
    ): Effect.Effect<ReadonlyArray<CatalogColorwaySummary>>;
    importYarn(
      userId: UserId,
      id: CatalogYarnId,
      colorwayIds: ReadonlyArray<CatalogColorwayId>,
    ): Effect.Effect<
      Yarn,
      CatalogYarnNotFound | BrandLimitReached | YarnLimitReached | ColorwayLimitReached
    >;
  }
>()("woolywonders/api/features/catalog/CatalogService") {
  static readonly layerNoDeps = Layer.effect(
    CatalogService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;

      // The first three of the `colorways` rows, in the order they are listed.
      const colorChipsOf = (colorways: Statement.Fragment) => sql`(
        SELECT coalesce(
          json_agg(
            json_build_object('colorFamily', color_family, 'exactColor', exact_color)
            ORDER BY name, id
          ),
          '[]'
        )
        FROM (SELECT * FROM (${colorways}) AS c ORDER BY name, id LIMIT 3) AS first_colorways
      )`;

      const PageRequest = { limit: Schema.Int, offset: Schema.Int };

      // Names break no ties, ids do, so pages neither repeat nor skip rows.
      const findCatalogPage = SqlSchema.findAll({
        Request: Schema.Struct(PageRequest),
        Result: CatalogSummary,
        execute: ({ limit, offset }) => {
          const colorways = sql`
            SELECT c.* FROM catalog_colorways AS c
            JOIN catalog_yarns AS y ON y.id = c.yarn_id
            WHERE y.catalog_id = catalogs.id
          `;
          return sql`
            SELECT catalogs.*,
              (SELECT count(*)::int FROM catalog_yarns WHERE catalog_id = catalogs.id)
                AS yarn_count,
              (SELECT count(*)::int FROM (${colorways}) AS c) AS colorway_count,
              ${colorChipsOf(colorways)} AS color_chips
            FROM catalogs
            ORDER BY catalogs.name, catalogs.id
            LIMIT ${limit} OFFSET ${offset}
          `.pipe(
            Effect.map((rows) =>
              rows.map((row) => ({
                catalog: row,
                yarnCount: row.yarnCount,
                colorwayCount: row.colorwayCount,
                colorChips: row.colorChips,
              })),
            ),
          );
        },
      });

      const findYarnPage = SqlSchema.findAll({
        Request: Schema.Struct({ userId: UserId, catalogId: CatalogId, ...PageRequest }),
        Result: CatalogYarnSummary,
        execute: ({ userId, catalogId, limit, offset }) =>
          sql`
            SELECT y.*, mine.id AS imported_yarn_id,
              (SELECT count(*)::int FROM catalog_colorways WHERE yarn_id = y.id)
                AS colorway_count,
              ${colorChipsOf(sql`SELECT * FROM catalog_colorways WHERE yarn_id = y.id`)}
                AS color_chips
            FROM catalog_yarns AS y
            LEFT JOIN yarns AS mine ON mine.catalog_yarn_id = y.id AND mine.user_id = ${userId}
            WHERE y.catalog_id = ${catalogId}
            ORDER BY y.name, y.id
            LIMIT ${limit} OFFSET ${offset}
          `.pipe(
            Effect.map((rows) =>
              rows.map((row) => ({
                yarn: row,
                colorwayCount: row.colorwayCount,
                colorChips: row.colorChips,
                importedYarnId: row.importedYarnId,
              })),
            ),
          ),
      });

      const findColorways = SqlSchema.findAll({
        Request: Schema.Struct({ userId: UserId, id: CatalogYarnId }),
        Result: CatalogColorwaySummary,
        execute: ({ userId, id }) =>
          sql`
            SELECT c.*,
              EXISTS (
                SELECT FROM colorways WHERE yarn_id = mine.id AND catalog_colorway_id = c.id
              ) AS imported
            FROM catalog_colorways AS c
            LEFT JOIN yarns AS mine
              ON mine.catalog_yarn_id = c.yarn_id AND mine.user_id = ${userId}
            WHERE c.yarn_id = ${id}
            ORDER BY c.name, c.id
          `.pipe(
            Effect.map((rows) => rows.map((row) => ({ colorway: row, imported: row.imported }))),
          ),
      });

      const findYarn = SqlSchema.findOne({
        Request: YarnId,
        Result: Yarn,
        execute: (id) => sql`
          SELECT * FROM (${yarnsWithCatalogPhotos(sql, "yarns")}) AS yarns WHERE id = ${id}
        `,
      });

      const count = (query: Statement.Fragment) =>
        sql<{ readonly count: number }>`SELECT count(*)::int AS count FROM (${query}) AS rows`.pipe(
          Effect.map(([row]) => row.count),
        );

      const listCatalogs = Effect.fn("CatalogService.listCatalogs")((params: PageParams) =>
        Effect.all(
          { items: findCatalogPage(params), total: count(sql`SELECT FROM catalogs`) },
          { concurrency: 2 },
        ).pipe(Effect.orDie),
      );

      const listYarns = Effect.fn("CatalogService.listYarns")(
        (userId: UserId, catalogId: CatalogId, params: PageParams) =>
          Effect.all(
            {
              items: findYarnPage({ userId, catalogId, ...params }),
              total: count(sql`SELECT FROM catalog_yarns WHERE catalog_id = ${catalogId}`),
            },
            { concurrency: 2 },
          ).pipe(Effect.orDie),
      );

      const listColorways = Effect.fn("CatalogService.listColorways")(
        (userId: UserId, id: CatalogYarnId) => findColorways({ userId, id }).pipe(Effect.orDie),
      );

      // The owner's brand for the catalog: the one linked to it, else the one
      // of the same name in any case, which gets linked to it unless it already
      // is to another, else a new one with the catalog's name and notes.
      // Updating or locking it keeps it from being deleted before the yarn
      // references it.
      const resolveBrand = Effect.fnUntraced(function* (
        userId: UserId,
        catalogId: CatalogId,
        catalogName: string,
      ) {
        const [linked] = yield* sql<{ readonly id: BrandId }>`
          SELECT id FROM brands WHERE user_id = ${userId} AND catalog_id = ${catalogId}
          FOR KEY SHARE
        `;
        if (linked !== undefined) {
          return linked.id;
        }
        const [named] = yield* sql<{ readonly id: BrandId }>`
          UPDATE brands SET catalog_id = coalesce(catalog_id, ${catalogId})
          WHERE user_id = ${userId} AND lower(name) = lower(${catalogName})
          RETURNING id
        `;
        if (named !== undefined) {
          return named.id;
        }
        if (
          (yield* count(sql`SELECT FROM brands WHERE user_id = ${userId}`)) >= MAX_BRANDS_PER_USER
        ) {
          return yield* new BrandLimitReached({ limit: MAX_BRANDS_PER_USER });
        }
        const [created] = yield* sql<{ readonly id: BrandId }>`
          INSERT INTO brands (id, user_id, catalog_id, name, notes, created_at, updated_at)
          SELECT uuidv7(), ${userId}, id, name, notes, now(), now()
          FROM catalogs WHERE id = ${catalogId}
          RETURNING id
        `;
        return created.id;
      });

      // The owner's yarn for the catalog yarn, with its properties and notes.
      // Its cover photo shows through the link.
      const createYarn = Effect.fnUntraced(function* (
        userId: UserId,
        id: CatalogYarnId,
        brandId: BrandId,
      ) {
        if (
          (yield* count(sql`SELECT FROM yarns WHERE user_id = ${userId}`)) >= MAX_YARNS_PER_USER
        ) {
          return yield* new YarnLimitReached({ limit: MAX_YARNS_PER_USER });
        }
        const [yarn] = yield* sql<{ readonly id: YarnId }>`
          INSERT INTO yarns (id, user_id, brand_id, catalog_yarn_id, name, hook_size_mm,
            weight, weight_grams, length_meters, composition, notes, created_at, updated_at)
          SELECT uuidv7(), ${userId}, ${brandId}, id, name, hook_size_mm,
            weight, weight_grams, length_meters, composition, notes, now(), now()
          FROM catalog_yarns WHERE id = ${id}
          RETURNING id
        `;
        return yarn.id;
      });

      // Locking the owner serializes this with their other creates, so each
      // limit counts the rows committed before it. Locking their imported yarn
      // does the same for its colorways, and keeps it from being deleted before
      // they are inserted. Only what is missing is created, with the catalog's
      // notes; nothing already imported is overwritten.
      const importYarn = Effect.fn("CatalogService.importYarn")(
        function* (
          userId: UserId,
          id: CatalogYarnId,
          colorwayIds: ReadonlyArray<CatalogColorwayId>,
        ) {
          const importedId = yield* Effect.gen(function* () {
            yield* sql`SELECT FROM "user" WHERE id = ${userId} FOR NO KEY UPDATE`;
            const [source] = yield* sql<{
              readonly catalogId: CatalogId;
              readonly catalogName: string;
            }>`
              SELECT c.id AS catalog_id, c.name AS catalog_name FROM catalog_yarns AS y
              JOIN catalogs AS c ON c.id = y.catalog_id
              WHERE y.id = ${id}
            `;
            if (source === undefined) {
              return yield* new CatalogYarnNotFound({ id });
            }

            const [imported] = yield* sql<{ readonly id: YarnId }>`
              SELECT id FROM yarns WHERE user_id = ${userId} AND catalog_yarn_id = ${id}
              FOR NO KEY UPDATE
            `;
            const yarnId =
              imported?.id ??
              (yield* createYarn(
                userId,
                id,
                yield* resolveBrand(userId, source.catalogId, source.catalogName),
              ));

            yield* sql`
              INSERT INTO colorways (id, yarn_id, catalog_colorway_id, name, color_family,
                exact_color, notes, created_at, updated_at)
              SELECT uuidv7(), ${yarnId}, id, name, color_family, exact_color, notes, now(), now()
              FROM catalog_colorways
              WHERE yarn_id = ${id} AND id IN ${sql.in(colorwayIds)}
              ON CONFLICT (yarn_id, catalog_colorway_id) DO NOTHING
            `;
            // Rolls the whole import back.
            if (
              (yield* count(sql`SELECT FROM colorways WHERE yarn_id = ${yarnId}`)) >
              MAX_COLORWAYS_PER_YARN
            ) {
              return yield* new ColorwayLimitReached({ limit: MAX_COLORWAYS_PER_YARN });
            }
            return yarnId;
          }).pipe(sql.withTransaction);
          return yield* findYarn(importedId);
        },
        Effect.catchTags({
          NoSuchElementError: Effect.die,
          SqlError: Effect.die,
          SchemaError: Effect.die,
        }),
      );

      return CatalogService.of({ listCatalogs, listYarns, listColorways, importYarn });
    }),
  );

  static readonly layer = this.layerNoDeps.pipe(Layer.provide(DatabaseLayer));
}
