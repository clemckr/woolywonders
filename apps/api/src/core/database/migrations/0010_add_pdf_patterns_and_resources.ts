import { Effect } from "effect";
import { SqlClient } from "effect/sql";

// Values are validated by the `Pattern` model on the server, not here.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // A PDF Pattern is kept as its uploaded PDF, a storage key that never
  // leaves the server; a Written Pattern has none. The unique pair is only
  // there to be referenced below.
  yield* sql`
    ALTER TABLE patterns
    ADD COLUMN kind text NOT NULL DEFAULT 'written' CHECK (kind IN ('written', 'pdf')),
    ADD COLUMN pdf_file text,
    ADD CONSTRAINT patterns_pdf_file_check CHECK ((kind = 'pdf') = (pdf_file IS NOT NULL)),
    ADD CONSTRAINT patterns_id_kind_key UNIQUE (id, kind)
  `;

  // Only a Written Pattern holds Sections and Steps, and the database itself
  // says so, without a trigger: each row carries the kind of its pattern,
  // which can only be 'written', and references the pattern by id and kind
  // together. A row for a PDF Pattern has no (id, 'written') pair to point
  // at, and a pattern cannot change kind while it has rows. This replaces
  // the reference by id alone and keeps its cascade.
  for (const table of ["pattern_sections", "pattern_steps"]) {
    yield* sql`
      ALTER TABLE ${sql(table)}
      ADD COLUMN pattern_kind text NOT NULL DEFAULT 'written' CHECK (pattern_kind = 'written'),
      DROP CONSTRAINT ${sql(`${table}_pattern_id_fkey`)},
      ADD CONSTRAINT ${sql(`${table}_pattern_id_pattern_kind_fkey`)}
        FOREIGN KEY (pattern_id, pattern_kind) REFERENCES patterns (id, kind) ON DELETE CASCADE
    `;
  }

  // A link or a file, never both: `file` is a storage key that never leaves
  // the server either, and `content_type` what its first bytes said it was.
  // Positions are not unique, so a reorder can write rows in any order.
  yield* sql`
    CREATE TABLE pattern_resources (
      id uuid PRIMARY KEY,
      pattern_id uuid NOT NULL REFERENCES patterns (id) ON DELETE CASCADE,
      position integer NOT NULL,
      title text,
      url text,
      file text,
      content_type text,
      CHECK ((url IS NULL) <> (file IS NULL)),
      CHECK ((file IS NULL) = (content_type IS NULL))
    )
  `;

  // Read in order with their pattern; also serves the cascade.
  yield* sql`
    CREATE INDEX pattern_resources_pattern_id_position_idx
    ON pattern_resources (pattern_id, position)
  `;
});
