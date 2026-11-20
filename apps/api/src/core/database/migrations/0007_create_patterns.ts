import { Effect } from "effect";
import { SqlClient } from "effect/sql";

// Values are validated by the `Pattern` model on the server, not here.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // `aliases` holds `[{ name, definition } | { name, works, makes }]` in
  // order: nothing references an Alias.
  yield* sql`
    CREATE TABLE patterns (
      id uuid PRIMARY KEY,
      user_id text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
      name text NOT NULL,
      author_notes text,
      aliases jsonb NOT NULL,
      created_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL
    )
  `;

  // Owned through their pattern, with ids chosen by the editor. Sections and
  // Steps share one `position` space: a Section is a header between Steps.
  // Positions are not unique, so a save can reorder rows in any order.
  yield* sql`
    CREATE TABLE pattern_sections (
      id uuid PRIMARY KEY,
      pattern_id uuid NOT NULL REFERENCES patterns (id) ON DELETE CASCADE,
      position integer NOT NULL,
      title text NOT NULL
    )
  `;
  yield* sql`
    CREATE TABLE pattern_steps (
      id uuid PRIMARY KEY,
      pattern_id uuid NOT NULL REFERENCES patterns (id) ON DELETE CASCADE,
      position integer NOT NULL,
      text text NOT NULL,
      repeat integer NOT NULL
    )
  `;

  // The first is the yarn in use when the Pattern starts.
  yield* sql`
    CREATE TABLE pattern_yarns (
      id uuid PRIMARY KEY,
      pattern_id uuid NOT NULL REFERENCES patterns (id) ON DELETE CASCADE,
      position integer NOT NULL,
      label text NOT NULL,
      weight text NOT NULL,
      color color_family
    )
  `;

  // Every query is scoped to the owner, or the pattern for its rows, which
  // are read in order. Lists are ordered by creation date. The pattern
  // indexes also serve the cascade.
  yield* sql`CREATE INDEX patterns_user_id_created_at_idx ON patterns (user_id, created_at DESC)`;
  yield* sql`
    CREATE INDEX pattern_sections_pattern_id_position_idx ON pattern_sections (pattern_id, position)
  `;
  yield* sql`
    CREATE INDEX pattern_steps_pattern_id_position_idx ON pattern_steps (pattern_id, position)
  `;
  yield* sql`
    CREATE INDEX pattern_yarns_pattern_id_position_idx ON pattern_yarns (pattern_id, position)
  `;
});
