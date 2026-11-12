import type { Page, PageParams } from "@woolywonders/core";
import type { SqlError } from "effect/sql";

import {
  Brand,
  BrandId,
  BrandInUse,
  BrandLimitReached,
  BrandNameTaken,
  BrandNotFound,
  MAX_BRANDS_PER_USER,
  UserId,
} from "@woolywonders/core";
import { Context, Effect, Layer, Option, Schema } from "effect";
import { SqlClient, SqlModel, SqlSchema } from "effect/sql";

import { DatabaseLayer } from "#/core/database/database-layer.ts";

// See migration 0002.
const BRAND_NAME_KEY = "brands_user_id_name_key";

// The `(user_id, lower(name))` index rejects a name the owner already uses,
// in any case.
const nameTakenOrDie = (name: string) => (error: SqlError.SqlError) =>
  error.reason._tag === "UniqueViolation" && error.reason.constraint === BRAND_NAME_KEY
    ? Effect.fail(new BrandNameTaken({ name }))
    : Effect.die(error);

// Every operation is scoped to the owner in SQL, so a brand owned by someone
// else is indistinguishable from a missing one. Database and encoding failures
// are unexpected, so they become defects and the service interface only
// exposes domain errors.
export class BrandService extends Context.Service<
  BrandService,
  {
    list(userId: UserId, params: PageParams): Effect.Effect<Page<Brand>>;
    findById(userId: UserId, id: BrandId): Effect.Effect<Brand, BrandNotFound>;
    create(
      userId: UserId,
      input: typeof Brand.jsonCreate.Type,
    ): Effect.Effect<Brand, BrandLimitReached | BrandNameTaken>;
    update(
      userId: UserId,
      id: BrandId,
      input: typeof Brand.jsonUpdate.Type,
    ): Effect.Effect<Brand, BrandNotFound | BrandNameTaken>;
    remove(userId: UserId, id: BrandId): Effect.Effect<void, BrandNotFound | BrandInUse>;
    // The owner's brand of that name in any case, or a new one.
    findOrCreate(userId: UserId, name: string): Effect.Effect<Brand, BrandLimitReached>;
  }
>()("woolywonders/api/features/directory/BrandService") {
  static readonly layerNoDeps = Layer.effect(
    BrandService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;

      const repo = yield* SqlModel.makeRepository(Brand, {
        tableName: "brands",
        spanPrefix: "BrandService",
        idColumn: "id",
      });

      const OwnedBrand = Schema.Struct({ id: BrandId, userId: UserId });

      // The id breaks ties between brands created in the same instant, so
      // pages neither repeat nor skip them.
      const findPageOwned = SqlSchema.findAll({
        Request: Schema.Struct({ userId: UserId, limit: Schema.Int, offset: Schema.Int }),
        Result: Brand,
        execute: ({ userId, limit, offset }) => sql`
          SELECT * FROM brands WHERE user_id = ${userId}
          ORDER BY created_at DESC, id DESC
          LIMIT ${limit} OFFSET ${offset}
        `,
      });

      const countOwned = (userId: UserId) =>
        sql<{ readonly count: number }>`
          SELECT count(*)::int AS count FROM brands WHERE user_id = ${userId}
        `.pipe(Effect.map(([{ count }]) => count));

      const findOneOwned = SqlSchema.findOne({
        Request: OwnedBrand,
        Result: Brand,
        execute: ({ id, userId }) =>
          sql`SELECT * FROM brands WHERE id = ${id} AND user_id = ${userId}`,
      });

      // Served by the `(user_id, lower(name))` index.
      const findOneByName = SqlSchema.findOneOption({
        Request: Schema.Struct({ userId: UserId, name: Schema.String }),
        Result: Brand,
        execute: ({ userId, name }) =>
          sql`SELECT * FROM brands WHERE user_id = ${userId} AND lower(name) = lower(${name})`,
      });

      const updateOwned = SqlSchema.findOne({
        Request: Schema.Struct({ userId: UserId, brand: Brand.update }),
        Result: Brand,
        execute: ({ userId, brand }) => sql`
          UPDATE brands SET ${sql.update(brand, ["id"])}
          WHERE id = ${brand.id} AND user_id = ${userId}
          RETURNING *
        `,
      });

      const deleteOwned = SqlSchema.findOne({
        Request: OwnedBrand,
        Result: Brand,
        execute: ({ id, userId }) =>
          sql`DELETE FROM brands WHERE id = ${id} AND user_id = ${userId} RETURNING *`,
      });

      const list = Effect.fn("BrandService.list")((userId: UserId, params: PageParams) =>
        Effect.all(
          { items: findPageOwned({ userId, ...params }), total: countOwned(userId) },
          { concurrency: 2 },
        ).pipe(Effect.orDie),
      );

      const findById = Effect.fn("BrandService.findById")((userId: UserId, id: BrandId) =>
        findOneOwned({ id, userId }).pipe(
          Effect.catchTags({
            NoSuchElementError: () => new BrandNotFound({ id }),
            SchemaError: Effect.die,
            SqlError: Effect.die,
          }),
        ),
      );

      // Locking the owner serializes their creates, so each one counts the rows
      // committed before it and concurrent creates cannot overshoot the limit.
      const create = Effect.fn("BrandService.create")(function* (
        userId: UserId,
        input: typeof Brand.jsonCreate.Type,
      ) {
        const brand = yield* Brand.insert.makeEffect({ ...input, userId }).pipe(Effect.orDie);
        return yield* Effect.gen(function* () {
          yield* sql`SELECT FROM "user" WHERE id = ${userId} FOR NO KEY UPDATE`;
          const count = yield* countOwned(userId);
          if (count >= MAX_BRANDS_PER_USER) {
            return yield* new BrandLimitReached({ limit: MAX_BRANDS_PER_USER });
          }
          return yield* repo.insert(brand);
        }).pipe(
          sql.withTransaction,
          Effect.catchTags({ SqlError: nameTakenOrDie(input.name), SchemaError: Effect.die }),
        );
      });

      const update = Effect.fn("BrandService.update")(function* (
        userId: UserId,
        id: BrandId,
        input: typeof Brand.jsonUpdate.Type,
      ) {
        const brand = yield* Brand.update.makeEffect({ ...input, id }).pipe(Effect.orDie);
        return yield* updateOwned({ userId, brand }).pipe(
          Effect.catchTags({
            NoSuchElementError: () => new BrandNotFound({ id }),
            SchemaError: Effect.die,
            SqlError: nameTakenOrDie(input.name),
          }),
        );
      });

      // The yarns' foreign key rejects deleting a brand they still reference.
      const remove = Effect.fn("BrandService.remove")((userId: UserId, id: BrandId) =>
        deleteOwned({ id, userId }).pipe(
          Effect.asVoid,
          Effect.catchTags({
            NoSuchElementError: () => new BrandNotFound({ id }),
            SchemaError: Effect.die,
            SqlError: (error) =>
              error.reason._tag === "ConstraintError"
                ? Effect.fail(new BrandInUse({ id }))
                : Effect.die(error),
          }),
        ),
      );

      // ponytail: a concurrent create of the same name fails as a defect;
      // look the brand up again if that ever happens in practice.
      const findOrCreate = Effect.fn("BrandService.findOrCreate")(function* (
        userId: UserId,
        name: string,
      ) {
        const existing = yield* findOneByName({ userId, name }).pipe(Effect.orDie);
        if (Option.isSome(existing)) {
          return existing.value;
        }
        return yield* create(userId, { name, notes: Option.none() }).pipe(
          Effect.catchTag("BrandNameTaken", Effect.die),
        );
      });

      return BrandService.of({ list, findById, create, update, remove, findOrCreate });
    }),
  );

  static readonly layer = this.layerNoDeps.pipe(Layer.provide(DatabaseLayer));
}
