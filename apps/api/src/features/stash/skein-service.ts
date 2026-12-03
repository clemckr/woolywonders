import type { Page, PageParams, SkeinCreateMany } from "@woolywonders/core";
import type { Cause } from "effect";
import type { SqlError } from "effect/sql";

import {
  ColorwayNotFound,
  MAX_SKEINS_PER_USER,
  Skein,
  SkeinId,
  SkeinLimitReached,
  SkeinNotFound,
  UserId,
} from "@woolywonders/core";
import { Context, Effect, Layer, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";

import { DatabaseLayer } from "#/core/database/database-layer.ts";
import { colorwaysWithCatalogPhotos } from "#/features/directory/photo-store.ts";

// Database and encoding failures are unexpected, so they become defects
// and the service interface only exposes domain errors.
const orNotFound =
  (id: SkeinId) =>
  <A>(self: Effect.Effect<A, Cause.NoSuchElementError | Schema.SchemaError | SqlError.SqlError>) =>
    self.pipe(
      Effect.catchTags({
        NoSuchElementError: () => new SkeinNotFound({ id }),
        SchemaError: Effect.die,
        SqlError: Effect.die,
      }),
    );

// Rows of `withColorway`, with the colorway's columns nested under `colorway`.
const nestColorway = Effect.map((rows: ReadonlyArray<Record<string, unknown>>) =>
  rows.map(
    ({
      skeinId,
      skeinNotes,
      skeinCreatedAt,
      skeinUpdatedAt,
      userId,
      remaining,
      dyeLot,
      ...colorway
    }) => ({
      id: skeinId,
      userId,
      colorwayId: colorway.id,
      remaining,
      dyeLot,
      notes: skeinNotes,
      createdAt: skeinCreatedAt,
      updatedAt: skeinUpdatedAt,
      colorway,
    }),
  ),
);

// Every operation is scoped to the owner in SQL, so a skein owned by someone
// else is indistinguishable from a missing one. Every read joins the skein's
// colorway, as colorway reads show it.
export class SkeinService extends Context.Service<
  SkeinService,
  {
    list(userId: UserId, params: PageParams): Effect.Effect<Page<Skein>>;
    findById(userId: UserId, id: SkeinId): Effect.Effect<Skein, SkeinNotFound>;
    create(
      userId: UserId,
      input: typeof Skein.jsonCreate.Type,
    ): Effect.Effect<Skein, ColorwayNotFound | SkeinLimitReached>;
    createMany(
      userId: UserId,
      input: SkeinCreateMany,
    ): Effect.Effect<ReadonlyArray<Skein>, ColorwayNotFound | SkeinLimitReached>;
    update(
      userId: UserId,
      id: SkeinId,
      input: typeof Skein.jsonUpdate.Type,
    ): Effect.Effect<Skein, SkeinNotFound>;
    remove(userId: UserId, id: SkeinId): Effect.Effect<void, SkeinNotFound>;
  }
>()("woolywonders/api/features/stash/SkeinService") {
  static readonly layerNoDeps = Layer.effect(
    SkeinService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;

      // The skeins of the `source` table joined to their colorway. The skein's
      // columns that clash with the colorway's are prefixed with `skein_`.
      const withColorway = (source: string) => sql`
        SELECT colorway.*, skein.id AS skein_id, skein.user_id, skein.remaining, skein.dye_lot,
          skein.notes AS skein_notes, skein.created_at AS skein_created_at,
          skein.updated_at AS skein_updated_at
        FROM ${sql(source)} AS skein
        JOIN (${colorwaysWithCatalogPhotos(sql, "colorways")}) AS colorway
          ON colorway.id = skein.colorway_id
      `;

      const OwnedSkein = Schema.Struct({ id: SkeinId, userId: UserId });

      // The id breaks ties between skeins created in the same instant, so
      // pages neither repeat nor skip them.
      const findPageOwned = SqlSchema.findAll({
        Request: Schema.Struct({ userId: UserId, limit: Schema.Int, offset: Schema.Int }),
        Result: Skein,
        execute: ({ userId, limit, offset }) =>
          sql`
            ${withColorway("skeins")}
            WHERE skein.user_id = ${userId}
            ORDER BY skein.created_at DESC, skein.id DESC
            LIMIT ${limit} OFFSET ${offset}
          `.pipe(nestColorway),
      });

      const countOwned = (userId: UserId) =>
        sql<{ readonly count: number }>`
          SELECT count(*)::int AS count FROM skeins WHERE user_id = ${userId}
        `.pipe(Effect.map(([{ count }]) => count));

      const findOneOwned = SqlSchema.findOne({
        Request: OwnedSkein,
        Result: Skein,
        execute: ({ id, userId }) =>
          sql`
            ${withColorway("skeins")} WHERE skein.id = ${id} AND skein.user_id = ${userId}
          `.pipe(nestColorway),
      });

      const insertAll = SqlSchema.findAll({
        Request: Schema.Array(Skein.insert),
        Result: Skein,
        execute: (skeins) =>
          sql`
            WITH inserted AS (INSERT INTO skeins ${sql.insert(skeins)} RETURNING *)
            ${withColorway("inserted")}
            ORDER BY skein.id
          `.pipe(nestColorway),
      });

      const updateOwned = SqlSchema.findOne({
        Request: Schema.Struct({ userId: UserId, skein: Skein.update }),
        Result: Skein,
        execute: ({ userId, skein }) =>
          sql`
            WITH updated AS (
              UPDATE skeins SET ${sql.update(skein, ["id"])}
              WHERE id = ${skein.id} AND user_id = ${userId}
              RETURNING *
            )
            ${withColorway("updated")}
          `.pipe(nestColorway),
      });

      const deleteOwned = SqlSchema.findOne({
        Request: OwnedSkein,
        Result: Schema.Struct({ id: SkeinId }),
        execute: ({ id, userId }) =>
          sql`DELETE FROM skeins WHERE id = ${id} AND user_id = ${userId} RETURNING id`,
      });

      const list = Effect.fn("SkeinService.list")((userId: UserId, params: PageParams) =>
        Effect.all(
          { items: findPageOwned({ userId, ...params }), total: countOwned(userId) },
          { concurrency: 2 },
        ).pipe(Effect.orDie),
      );

      const findById = Effect.fn("SkeinService.findById")((userId: UserId, id: SkeinId) =>
        findOneOwned({ id, userId }).pipe(orNotFound(id)),
      );

      // Locking the owner serializes their creates, so each one counts the rows
      // committed before it and concurrent creates cannot overshoot the limit.
      // Locking the colorway checks its owner and keeps it from being deleted
      // before the insert. The skeins are inserted together: all or none.
      const createMany = Effect.fn("SkeinService.createMany")(
        function* (userId: UserId, { lots, ...input }: SkeinCreateMany) {
          const skeins = yield* Effect.forEach(
            lots.flatMap(({ dyeLot, count }) => Array.from({ length: count }, () => dyeLot)),
            (dyeLot) => Skein.insert.makeEffect({ ...input, dyeLot, userId }),
          ).pipe(Effect.orDie);
          return yield* Effect.gen(function* () {
            yield* sql`SELECT FROM "user" WHERE id = ${userId} FOR NO KEY UPDATE`;
            const colorways = yield* sql`
              SELECT FROM colorways
              WHERE id = ${input.colorwayId}
                AND yarn_id IN (SELECT id FROM yarns WHERE user_id = ${userId})
              FOR KEY SHARE
            `;
            if (colorways.length === 0) {
              return yield* new ColorwayNotFound({ id: input.colorwayId });
            }
            const owned = yield* countOwned(userId);
            if (owned + skeins.length > MAX_SKEINS_PER_USER) {
              return yield* new SkeinLimitReached({ limit: MAX_SKEINS_PER_USER });
            }
            return yield* insertAll(skeins);
          }).pipe(sql.withTransaction);
        },
        Effect.catchTags({ SqlError: Effect.die, SchemaError: Effect.die }),
      );

      const create = Effect.fn("SkeinService.create")(
        (userId: UserId, { dyeLot, ...input }: typeof Skein.jsonCreate.Type) =>
          createMany(userId, { ...input, lots: [{ dyeLot, count: 1 }] }).pipe(
            Effect.flatMap(([skein]) => Effect.fromNullishOr(skein)),
            Effect.catchTag("NoSuchElementError", Effect.die),
          ),
      );

      const update = Effect.fn("SkeinService.update")(function* (
        userId: UserId,
        id: SkeinId,
        input: typeof Skein.jsonUpdate.Type,
      ) {
        const skein = yield* Skein.update.makeEffect({ ...input, id }).pipe(Effect.orDie);
        return yield* updateOwned({ userId, skein }).pipe(orNotFound(id));
      });

      const remove = Effect.fn("SkeinService.remove")((userId: UserId, id: SkeinId) =>
        deleteOwned({ id, userId }).pipe(Effect.asVoid, orNotFound(id)),
      );

      return SkeinService.of({ list, findById, create, createMany, update, remove });
    }),
  );

  static readonly layer = this.layerNoDeps.pipe(Layer.provide(DatabaseLayer));
}
