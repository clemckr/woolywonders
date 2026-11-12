import type { Page, PageParams } from "@woolywonders/core";
import type { Cause } from "effect";
import type { SqlError } from "effect/sql";

import {
  ColorwayNotFound,
  UserId,
  Wish,
  WishAlreadyExists,
  WishId,
  WishNotFound,
} from "@woolywonders/core";
import { Context, Effect, Layer, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";

import { DatabaseLayer } from "#/core/database/database-layer.ts";
import { colorwaysWithCatalogPhotos } from "#/features/directory/photo-store.ts";

// Database and encoding failures are unexpected, so they become defects
// and the service interface only exposes domain errors.
const orNotFound =
  (id: WishId) =>
  <A>(self: Effect.Effect<A, Cause.NoSuchElementError | Schema.SchemaError | SqlError.SqlError>) =>
    self.pipe(
      Effect.catchTags({
        NoSuchElementError: () => new WishNotFound({ id }),
        SchemaError: Effect.die,
        SqlError: Effect.die,
      }),
    );

// Rows of `withColorway`, with the colorway's columns nested under `colorway`.
const nestColorway = Effect.map((rows: ReadonlyArray<Record<string, unknown>>) =>
  rows.map(({ wishId, wishCreatedAt, wishUpdatedAt, userId, quantity, ...colorway }) => ({
    id: wishId,
    userId,
    colorwayId: colorway.id,
    quantity,
    createdAt: wishCreatedAt,
    updatedAt: wishUpdatedAt,
    colorway,
  })),
);

// Every operation is scoped to the owner in SQL, so a wish owned by someone
// else is indistinguishable from a missing one. Every read joins the wish's
// colorway, as colorway reads show it.
export class WishService extends Context.Service<
  WishService,
  {
    list(userId: UserId, params: PageParams): Effect.Effect<Page<Wish>>;
    findById(userId: UserId, id: WishId): Effect.Effect<Wish, WishNotFound>;
    create(
      userId: UserId,
      input: typeof Wish.jsonCreate.Type,
    ): Effect.Effect<Wish, ColorwayNotFound | WishAlreadyExists>;
    update(
      userId: UserId,
      id: WishId,
      input: typeof Wish.jsonUpdate.Type,
    ): Effect.Effect<Wish, WishNotFound>;
    remove(userId: UserId, id: WishId): Effect.Effect<void, WishNotFound>;
  }
>()("woolywonders/api/features/wishlist/WishService") {
  static readonly layerNoDeps = Layer.effect(
    WishService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;

      // The wishes of the `source` table joined to their colorway. The wish's
      // columns that clash with the colorway's are prefixed with `wish_`.
      const withColorway = (source: string) => sql`
        SELECT colorway.*, wish.id AS wish_id, wish.user_id, wish.quantity,
          wish.created_at AS wish_created_at, wish.updated_at AS wish_updated_at
        FROM ${sql(source)} AS wish
        JOIN (${colorwaysWithCatalogPhotos(sql, "colorways")}) AS colorway
          ON colorway.id = wish.colorway_id
      `;

      const OwnedWish = Schema.Struct({ id: WishId, userId: UserId });

      // The id breaks ties between wishes created in the same instant, so
      // pages neither repeat nor skip them.
      const findPageOwned = SqlSchema.findAll({
        Request: Schema.Struct({ userId: UserId, limit: Schema.Int, offset: Schema.Int }),
        Result: Wish,
        execute: ({ userId, limit, offset }) =>
          sql`
            ${withColorway("wishes")}
            WHERE wish.user_id = ${userId}
            ORDER BY wish.created_at DESC, wish.id DESC
            LIMIT ${limit} OFFSET ${offset}
          `.pipe(nestColorway),
      });

      const countOwned = (userId: UserId) =>
        sql<{ readonly count: number }>`
          SELECT count(*)::int AS count FROM wishes WHERE user_id = ${userId}
        `.pipe(Effect.map(([{ count }]) => count));

      const findOneOwned = SqlSchema.findOne({
        Request: OwnedWish,
        Result: Wish,
        execute: ({ id, userId }) =>
          sql`
            ${withColorway("wishes")} WHERE wish.id = ${id} AND wish.user_id = ${userId}
          `.pipe(nestColorway),
      });

      // Finds nothing when the colorway is already wished for.
      const insert = SqlSchema.findOne({
        Request: Wish.insert,
        Result: Wish,
        execute: (wish) =>
          sql`
            WITH inserted AS (
              INSERT INTO wishes ${sql.insert(wish)}
              ON CONFLICT (colorway_id) DO NOTHING
              RETURNING *
            )
            ${withColorway("inserted")}
          `.pipe(nestColorway),
      });

      const updateOwned = SqlSchema.findOne({
        Request: Schema.Struct({ userId: UserId, wish: Wish.update }),
        Result: Wish,
        execute: ({ userId, wish }) =>
          sql`
            WITH updated AS (
              UPDATE wishes SET ${sql.update(wish, ["id"])}
              WHERE id = ${wish.id} AND user_id = ${userId}
              RETURNING *
            )
            ${withColorway("updated")}
          `.pipe(nestColorway),
      });

      const deleteOwned = SqlSchema.findOne({
        Request: OwnedWish,
        Result: Schema.Struct({ id: WishId }),
        execute: ({ id, userId }) =>
          sql`DELETE FROM wishes WHERE id = ${id} AND user_id = ${userId} RETURNING id`,
      });

      const list = Effect.fn("WishService.list")((userId: UserId, params: PageParams) =>
        Effect.all(
          { items: findPageOwned({ userId, ...params }), total: countOwned(userId) },
          { concurrency: 2 },
        ).pipe(Effect.orDie),
      );

      const findById = Effect.fn("WishService.findById")((userId: UserId, id: WishId) =>
        findOneOwned({ id, userId }).pipe(orNotFound(id)),
      );

      // Locking the colorway checks its owner and keeps it from being deleted
      // before the insert. The colorway's unique index caps the wishlist at
      // the owner's colorways.
      const create = Effect.fn("WishService.create")(
        function* (userId: UserId, input: typeof Wish.jsonCreate.Type) {
          const wish = yield* Wish.insert.makeEffect({ ...input, userId }).pipe(Effect.orDie);
          return yield* Effect.gen(function* () {
            const colorways = yield* sql`
              SELECT FROM colorways
              WHERE id = ${input.colorwayId}
                AND yarn_id IN (SELECT id FROM yarns WHERE user_id = ${userId})
              FOR KEY SHARE
            `;
            if (colorways.length === 0) {
              return yield* new ColorwayNotFound({ id: input.colorwayId });
            }
            return yield* insert(wish).pipe(
              Effect.catchTag(
                "NoSuchElementError",
                () => new WishAlreadyExists({ colorwayId: input.colorwayId }),
              ),
            );
          }).pipe(sql.withTransaction);
        },
        Effect.catchTags({ SqlError: Effect.die, SchemaError: Effect.die }),
      );

      const update = Effect.fn("WishService.update")(function* (
        userId: UserId,
        id: WishId,
        input: typeof Wish.jsonUpdate.Type,
      ) {
        const wish = yield* Wish.update.makeEffect({ ...input, id }).pipe(Effect.orDie);
        return yield* updateOwned({ userId, wish }).pipe(orNotFound(id));
      });

      const remove = Effect.fn("WishService.remove")((userId: UserId, id: WishId) =>
        deleteOwned({ id, userId }).pipe(Effect.asVoid, orNotFound(id)),
      );

      return WishService.of({ list, findById, create, update, remove });
    }),
  );

  static readonly layer = this.layerNoDeps.pipe(Layer.provide(DatabaseLayer));
}
