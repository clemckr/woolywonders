import { NodeServices } from "@effect/platform-node";
import { PgClient, PgMigrator } from "@effect/sql-pg";
import { Config, Layer, String } from "effect";
import { join } from "node:path";

// Application tables use snake_case columns and camelCase fields. better-auth
// manages its own camelCase tables through its own `pg` pool.
const PgClientLayer = PgClient.layerConfig({
  url: Config.Redacted("DATABASE_URL"),
  transformQueryNames: Config.succeed(String.camelToSnake),
  transformResultNames: Config.succeed(String.snakeToCamel),
});

// Migrations are `<id>_<name>.ts` files with a default-exported Effect.
const MigratorLayer = PgMigrator.layer({
  loader: PgMigrator.fromFileSystem(join(import.meta.dirname, "migrations")),
}).pipe(Layer.provide(NodeServices.layer));

// A `SqlClient` on a fully migrated database.
export const DatabaseLayer = MigratorLayer.pipe(Layer.provideMerge(PgClientLayer));
