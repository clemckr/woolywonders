import { Effect } from "effect";
import { SqlClient } from "effect/sql";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // The secret of a Shared Pattern's link; a pattern without one is not
  // shared. Unique, so a link opens one pattern, found by its index.
  yield* sql`ALTER TABLE patterns ADD COLUMN share_token text UNIQUE`;

  // Who opened the current link of a Shared Pattern and may read it since.
  // Revoking the link deletes them, as deleting the pattern or the user does.
  yield* sql`
    CREATE TABLE pattern_viewers (
      pattern_id uuid NOT NULL REFERENCES patterns (id) ON DELETE CASCADE,
      user_id text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
      PRIMARY KEY (pattern_id, user_id)
    )
  `;

  // Finds the patterns shared with a user, for their list; also serves the
  // user's cascade.
  yield* sql`CREATE INDEX pattern_viewers_user_id_idx ON pattern_viewers (user_id)`;
});
