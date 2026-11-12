import { Effect } from "effect";
import { SqlClient } from "effect/sql";

// Values are validated by the `Wish` model on the server, not here.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // The colorway is one of the owner's, which the server checks on create, so
  // it is unique on its own. Deleting a colorway, or its yarn, deletes the
  // wish for it.
  yield* sql`
    CREATE TABLE wishes (
      id uuid PRIMARY KEY,
      user_id text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
      colorway_id uuid NOT NULL UNIQUE REFERENCES colorways (id) ON DELETE CASCADE,
      quantity smallint NOT NULL,
      created_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL
    )
  `;

  // Every query is scoped to the owner and lists are ordered by creation
  // date. The colorway's unique index serves the cascade.
  yield* sql`CREATE INDEX wishes_user_id_created_at_idx ON wishes (user_id, created_at DESC)`;
});
