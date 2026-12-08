# Progress lives on Projects, never on Patterns

Focus mode Progress (current Step, Repeat, tally, done) is stored per Pattern within a Project, so saved Progress always belongs to one, and following a Pattern inside a Project starts from the Project's page. From the Pattern's own page, Focus mode runs as a draft: its Progress starts fresh and is never saved. Storing Progress on the Pattern would have been simpler for v1, but it rules out making the same Pattern twice, gives viewers of a Shared Pattern nowhere to keep their own place, and would need a migration once Projects arrive.

## Consequences

- A Project starts minimal (its Patterns and their Progress); choosing Colorways for Pattern Yarns comes later.
- Progress points at a Step, not a position, so it survives edits; if its Step is deleted it moves to the next one. Patterns are not versioned.
- Focus mode saves Progress on the device first and syncs it, latest change winning, so it keeps working offline.
