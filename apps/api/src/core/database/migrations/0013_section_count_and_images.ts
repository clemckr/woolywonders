import { Effect } from "effect";
import { SqlClient } from "effect/sql";

// Values are validated by the `Pattern` model on the server, not here.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // `images` holds up to three ids of the pattern's image Resources, in
  // order. Nothing references them: ids of a removed Resource are left out
  // when read, so removing a Resource needs no cleanup here.
  yield* sql`
    ALTER TABLE pattern_sections
    ADD COLUMN count integer NOT NULL DEFAULT 1,
    ADD COLUMN images jsonb NOT NULL DEFAULT '[]'
  `;
});
