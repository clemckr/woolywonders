import { Effect } from "effect";
import { SqlClient } from "effect/sql";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // Which time the current Step's Section is being worked, from 1 to the
  // Section's count. Not checked against it, which an edit can lower.
  yield* sql`ALTER TABLE project_patterns ADD COLUMN piece integer NOT NULL DEFAULT 1`;
});
