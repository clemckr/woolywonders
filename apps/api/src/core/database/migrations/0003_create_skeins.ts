import { Effect } from "effect";
import { SqlClient } from "effect/sql";

// Values are validated by the `Skein` model on the server, not here.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // The colorway is one of the owner's, which the server checks on create.
  // Deleting a colorway, or its yarn, deletes the skeins of it.
  yield* sql`
    CREATE TABLE skeins (
      id uuid PRIMARY KEY,
      user_id text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
      colorway_id uuid NOT NULL REFERENCES colorways (id) ON DELETE CASCADE,
      remaining smallint NOT NULL,
      dye_lot text,
      notes text,
      created_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL
    )
  `;

  // Every query is scoped to the owner and lists are ordered by creation
  // date. The colorway index serves the cascade when a colorway is deleted.
  yield* sql`CREATE INDEX skeins_user_id_created_at_idx ON skeins (user_id, created_at DESC)`;
  yield* sql`CREATE INDEX skeins_colorway_id_idx ON skeins (colorway_id)`;
});
