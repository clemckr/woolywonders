# Steps follow a strict grammar, parsed in core

A Step is parsed against a fixed grammar built on the Craft Yarn Council's US Abbreviations (counts, placements, repeat groups, color changes, turns) plus the Pattern's own Aliases, rather than kept as free text. This lets the app work out each Step's Stitch count and check that it works as many stitches as the previous Step left, which free text cannot do. The parser lives in `core` so the editor's live feedback and the API's validation are the same code.

## Consequences

- Stitch counts are always worked out, never written in a Step.
- Anything outside the grammar is an error. A Pattern can still be saved with errors, but Focus mode needs every Step valid.
- Rows or rounds are read from the Step's wording (`turn`, `around`, magic ring); a turning chain counts as a stitch only when the Step says so.
- The grammar is also the target for PDF Conversion, whose mistakes the validator then flags.
