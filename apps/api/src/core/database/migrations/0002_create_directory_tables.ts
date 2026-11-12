import { Effect } from "effect";
import { SqlClient } from "effect/sql";

// Values are validated by the `Brand`, `Yarn` and `Colorway` models on the
// server, not here.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // `(id, user_id)` is unique so that yarns can reference a brand of their
  // own owner. Names keep the case typed, and are unique per owner
  // regardless of case.
  yield* sql`
    CREATE TABLE brands (
      id uuid PRIMARY KEY,
      user_id text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
      name text NOT NULL,
      notes text,
      created_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL,
      UNIQUE (id, user_id)
    )
  `;
  yield* sql`CREATE UNIQUE INDEX brands_user_id_name_key ON brands (user_id, lower(name))`;

  // `composition` holds `[{ fiber, percentage }]`, `cover_photo` a storage
  // key. A brand cannot be deleted while yarns reference it.
  yield* sql`
    CREATE TABLE yarns (
      id uuid PRIMARY KEY,
      user_id text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
      brand_id uuid NOT NULL,
      name text NOT NULL,
      hook_size_mm double precision NOT NULL,
      weight text NOT NULL,
      weight_grams double precision,
      length_meters double precision,
      composition jsonb,
      cover_photo text,
      notes text,
      created_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL,
      FOREIGN KEY (brand_id, user_id) REFERENCES brands (id, user_id)
    )
  `;

  // In `ColorFamily` order, which is the order colorways sort by.
  yield* sql`
    CREATE TYPE color_family AS ENUM (
      'white', 'gray', 'black', 'brown', 'red', 'pink',
      'orange', 'yellow', 'green', 'blue', 'purple', 'multicolor'
    )
  `;

  // Owned through their yarn. `cover_photo` and `photos` hold storage keys.
  yield* sql`
    CREATE TABLE colorways (
      id uuid PRIMARY KEY,
      yarn_id uuid NOT NULL REFERENCES yarns (id) ON DELETE CASCADE,
      name text NOT NULL,
      color_family color_family NOT NULL,
      exact_color text,
      cover_photo text,
      photos jsonb NOT NULL DEFAULT '[]',
      notes text,
      created_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL
    )
  `;

  // Every query is scoped to the owner, or the yarn for colorways, and lists
  // are ordered by creation date. The brand index serves the foreign key
  // check when a brand is deleted.
  yield* sql`CREATE INDEX brands_user_id_created_at_idx ON brands (user_id, created_at DESC)`;
  yield* sql`CREATE INDEX yarns_user_id_created_at_idx ON yarns (user_id, created_at DESC)`;
  yield* sql`CREATE INDEX yarns_brand_id_idx ON yarns (brand_id)`;
  yield* sql`
    CREATE INDEX colorways_yarn_id_created_at_idx ON colorways (yarn_id, created_at DESC)
  `;
});
