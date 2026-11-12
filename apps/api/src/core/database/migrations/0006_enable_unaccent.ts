import { Effect } from "effect";
import { SqlClient } from "effect/sql";

// Lets the yarn search ignore accents. A trusted extension, so the database
// owner can create it.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE EXTENSION IF NOT EXISTS unaccent`;
});
