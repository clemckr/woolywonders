import { Effect } from "effect";
import { SqlClient } from "effect/sql";

// Values are validated by the `Project` model on the server, not here.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TABLE projects (
      id uuid PRIMARY KEY,
      user_id text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
      name text NOT NULL,
      created_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL
    )
  `;

  // One Pattern of a Project, with its Progress and an id chosen by the
  // client. The same pattern can appear more than once, and deleting it
  // removes it from its projects. The server moves Progress off a Step
  // before deleting it, so `SET NULL` only serves the pattern's own cascade.
  // Positions are not unique, so a save can reorder rows in any order.
  yield* sql`
    CREATE TABLE project_patterns (
      id uuid PRIMARY KEY,
      project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
      pattern_id uuid NOT NULL REFERENCES patterns (id) ON DELETE CASCADE,
      position integer NOT NULL,
      step_id uuid REFERENCES pattern_steps (id) ON DELETE SET NULL,
      repeat integer NOT NULL DEFAULT 1,
      tally integer NOT NULL DEFAULT 0,
      done boolean NOT NULL DEFAULT false
    )
  `;

  // The Colorway chosen for a Pattern Yarn, at most one each. The server
  // checks that the yarn is one of the pattern's and the colorway one of the
  // owner's. The choice goes away with either.
  yield* sql`
    CREATE TABLE project_pattern_yarns (
      project_pattern_id uuid NOT NULL REFERENCES project_patterns (id) ON DELETE CASCADE,
      pattern_yarn_id uuid NOT NULL REFERENCES pattern_yarns (id) ON DELETE CASCADE,
      colorway_id uuid NOT NULL REFERENCES colorways (id) ON DELETE CASCADE,
      PRIMARY KEY (project_pattern_id, pattern_yarn_id)
    )
  `;

  // My notes: one per user per pattern, whatever the projects using it. No
  // row means no notes.
  yield* sql`
    CREATE TABLE pattern_my_notes (
      user_id text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
      pattern_id uuid NOT NULL REFERENCES patterns (id) ON DELETE CASCADE,
      notes text NOT NULL,
      PRIMARY KEY (user_id, pattern_id)
    )
  `;

  // Every query is scoped to the owner, or the project for its patterns,
  // which are read in order. Lists are ordered by creation date. The other
  // indexes serve the cascades, and the pattern one finding the projects
  // that hold a pattern.
  yield* sql`CREATE INDEX projects_user_id_created_at_idx ON projects (user_id, created_at DESC)`;
  yield* sql`
    CREATE INDEX project_patterns_project_id_position_idx ON project_patterns (project_id, position)
  `;
  yield* sql`CREATE INDEX project_patterns_pattern_id_idx ON project_patterns (pattern_id)`;
  yield* sql`CREATE INDEX project_patterns_step_id_idx ON project_patterns (step_id)`;
  yield* sql`
    CREATE INDEX project_pattern_yarns_pattern_yarn_id_idx ON project_pattern_yarns (pattern_yarn_id)
  `;
  yield* sql`
    CREATE INDEX project_pattern_yarns_colorway_id_idx ON project_pattern_yarns (colorway_id)
  `;
  yield* sql`CREATE INDEX pattern_my_notes_pattern_id_idx ON pattern_my_notes (pattern_id)`;
});
