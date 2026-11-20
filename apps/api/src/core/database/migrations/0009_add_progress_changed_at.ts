import { Effect } from "effect";
import { SqlClient } from "effect/sql";

// When a Project Pattern's Progress last changed on the device that saved it,
// so the latest change wins when devices sync late. Never saved is older than
// any change, whatever the device's clock.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    ALTER TABLE project_patterns
    ADD COLUMN progress_changed_at timestamptz NOT NULL DEFAULT '-infinity'
  `;
});
