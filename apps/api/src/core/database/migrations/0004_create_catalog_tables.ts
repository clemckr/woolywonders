import { Effect } from "effect";
import { SqlClient } from "effect/sql";

// The catalogs are shared, read-only data.
// Their rows have the columns of the users' brands, yarns and colorways, see
// ADR 0001. Users import from them into their own brands, yarns and
// colorways, which they can then change freely.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TABLE catalogs (
      id uuid PRIMARY KEY,
      name text NOT NULL UNIQUE,
      notes text
    )
  `;

  // `cover_photo` and `photos` hold storage keys which, like the users'
  // photos, end with the photo's id and have a thumbnail next to them. They
  // are shown through the users' imports and never deleted by them.
  yield* sql`
    CREATE TABLE catalog_yarns (
      id uuid PRIMARY KEY,
      catalog_id uuid NOT NULL REFERENCES catalogs (id),
      name text NOT NULL,
      hook_size_mm double precision NOT NULL,
      weight text NOT NULL,
      weight_grams double precision,
      length_meters double precision,
      composition jsonb,
      cover_photo text,
      notes text
    )
  `;

  yield* sql`
    CREATE TABLE catalog_colorways (
      id uuid PRIMARY KEY,
      yarn_id uuid NOT NULL REFERENCES catalog_yarns (id) ON DELETE CASCADE,
      name text NOT NULL,
      color_family color_family NOT NULL,
      exact_color text,
      cover_photo text,
      photos jsonb NOT NULL DEFAULT '[]',
      notes text
    )
  `;

  yield* sql`CREATE INDEX catalog_yarns_catalog_id_idx ON catalog_yarns (catalog_id)`;
  yield* sql`CREATE INDEX catalog_colorways_yarn_id_idx ON catalog_colorways (yarn_id)`;

  // A user has at most one brand per catalog, one yarn per catalog yarn and,
  // in that yarn, one colorway per catalog colorway, so importing again adds
  // to them. They outlive the catalog entries they were imported from.
  yield* sql`
    ALTER TABLE brands
    ADD COLUMN catalog_id uuid REFERENCES catalogs (id) ON DELETE SET NULL,
    ADD UNIQUE (user_id, catalog_id)
  `;
  yield* sql`
    ALTER TABLE yarns
    ADD COLUMN catalog_yarn_id uuid REFERENCES catalog_yarns (id) ON DELETE SET NULL,
    ADD UNIQUE (user_id, catalog_yarn_id)
  `;
  yield* sql`
    ALTER TABLE colorways
    ADD COLUMN catalog_colorway_id uuid REFERENCES catalog_colorways (id) ON DELETE SET NULL,
    ADD UNIQUE (yarn_id, catalog_colorway_id)
  `;
});
