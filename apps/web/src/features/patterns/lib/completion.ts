/** Something the palette can put into a Step. */
export interface Entry {
  readonly insert: string;
  readonly meaning: string;
  /** Shown on the palette's button instead of `insert`. */
  readonly label?: string;
  /** A placement: it follows its stitch without a comma. */
  readonly attaches?: boolean;
  /** Where the caret lands inside `insert`, e.g. between a group's brackets; after it otherwise. */
  readonly caretOffset?: number;
}

const startsWith = (entry: Entry, typed: string) =>
  entry.insert.toLowerCase().startsWith(typed.toLowerCase());

/**
 * The longest end of what is typed, within the current item, that starts an entry, so that
 * multi-word entries keep matching across spaces: "change t" finds "change to A".
 */
export const typedFragment = (before: string, entries: ReadonlyArray<Entry>) => {
  const tail = before
    .slice(Math.max(...[",", "(", "["].map((mark) => before.lastIndexOf(mark))) + 1)
    .trimStart();
  for (const { index } of tail.matchAll(/(?<=^|\s)\S/g)) {
    const candidate = tail.slice(index);
    if (entries.some((entry) => startsWith(entry, candidate))) return candidate;
  }
  return "";
};

/** The entries the text before the caret is starting to spell, in palette order. */
export const matchesOf = (before: string, entries: ReadonlyArray<Entry>) => {
  const typed = typedFragment(before, entries);
  return typed === "" ? [] : entries.filter((entry) => startsWith(entry, typed));
};

/** Puts `entry` at the caret, in place of the fragment it completes, and says where the caret lands. */
export const complete = (
  from: { readonly text: string; readonly caret: number },
  entry: Entry,
  entries: ReadonlyArray<Entry>,
): { readonly text: string; readonly caret: number } => {
  const before = from.text.slice(0, from.caret);
  const after = from.text.slice(from.caret);
  const typed = typedFragment(before, entries);
  const head = before.slice(0, before.length - (startsWith(entry, typed) ? typed.length : 0));
  const item = head.trimEnd();
  const opens = item === "" || /[([]$/.test(item);
  // A placement follows its stitch and a stitch follows its count; anything else is a new item.
  const attaches = (entry.attaches ?? false) || /(?:^|[,([])\s*\d+$/.test(item);
  const glue = opens ? "" : item.endsWith(",") || attaches ? " " : ", ";
  const start = (opens ? head : item) + glue;
  // The trailing space ends the entry, so that the next one does not replace it.
  const inserted =
    entry.caretOffset !== undefined || /^[)\]]/.test(after) ? entry.insert : `${entry.insert} `;
  return {
    text: start + inserted + after,
    caret: start.length + (entry.caretOffset ?? inserted.length),
  };
};
