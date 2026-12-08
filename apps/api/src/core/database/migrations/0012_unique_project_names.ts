import { Effect } from "effect";
import { SqlClient } from "effect/sql";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // Names already used twice by an owner, in any case, are numbered like the
  // app does, "Name 2", "Name 3"…, the oldest project keeping its name.
  // ponytail: a numbered name already taken makes the index fail; rename it by hand then.
  yield* sql`
    UPDATE projects SET name = projects.name || ' ' || duplicate.rank
    FROM (
      SELECT id, row_number() OVER (
        PARTITION BY user_id, lower(name) ORDER BY created_at, id
      ) AS rank
      FROM projects
    ) AS duplicate
    WHERE duplicate.id = projects.id AND duplicate.rank > 1
  `;

  // Names keep the case typed, and are unique per owner regardless of case.
  yield* sql`CREATE UNIQUE INDEX projects_user_id_name_key ON projects (user_id, lower(name))`;
});
