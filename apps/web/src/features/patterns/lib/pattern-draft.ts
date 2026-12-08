import type { ColorFamily, PatternLine, PatternSource, YarnWeight } from "@woolywonders/core";

import { PatternYarnId, SectionId, StepId } from "@woolywonders/core";
import { Option } from "effect";

import type { PatternJson, PatternUpdate } from "#/features/patterns/services/pattern-service.ts";

export interface YarnDraft {
  readonly id: PatternYarnId;
  readonly label: string;
  readonly weight: typeof YarnWeight.Type;
  readonly color: typeof ColorFamily.Type | null;
}

export interface AliasDraft {
  /** For React only: Aliases have no id of their own. */
  readonly key: string;
  readonly name: string;
  /** Null when the Alias declares how many stitches it works and makes instead. */
  readonly definition: string | null;
  readonly works: number;
  readonly makes: number;
}

/** A Pattern as the editor's fields hold it. */
export interface PatternDraft {
  readonly name: string;
  readonly authorNotes: string;
  readonly yarns: ReadonlyArray<YarnDraft>;
  readonly aliases: ReadonlyArray<AliasDraft>;
  readonly lines: ReadonlyArray<PatternLine>;
}

export const draftOf = (pattern: PatternJson): PatternDraft => ({
  name: pattern.name,
  authorNotes: Option.getOrElse(pattern.authorNotes, () => ""),
  yarns: pattern.yarns.map((yarn) => ({ ...yarn, color: Option.getOrNull(yarn.color) })),
  aliases: pattern.aliases.map((alias) => ({
    key: crypto.randomUUID(),
    name: alias.name,
    definition: "definition" in alias ? alias.definition : null,
    works: "works" in alias ? alias.works : 1,
    makes: "makes" in alias ? alias.makes : 1,
  })),
  lines: pattern.lines,
});

/** The whole-document save. Names, titles and labels are trimmed, as the API stores them. */
export const toUpdate = (draft: PatternDraft): PatternUpdate => ({
  name: draft.name.trim(),
  authorNotes: draft.authorNotes.trim() === "" ? Option.none() : Option.some(draft.authorNotes),
  yarns: draft.yarns.map((yarn) => ({
    ...yarn,
    label: yarn.label.trim(),
    color: Option.fromNullOr(yarn.color),
  })),
  aliases: draft.aliases.map(({ name, definition, works, makes }) =>
    definition === null ? { name, works, makes } : { name, definition },
  ),
  lines: draft.lines.map((line) =>
    line.kind === "section" ? { ...line, title: line.title.trim() } : line,
  ),
});

/** What `analyzePattern` reads: the draft with its Pattern Yarns as labels. */
export const toSource = (draft: PatternDraft): PatternSource => ({
  lines: draft.lines,
  aliases: draft.aliases.map(({ name, definition, works, makes }) =>
    definition === null ? { name, works, makes } : { name, definition },
  ),
  yarns: draft.yarns.map((yarn) => yarn.label),
});

// ponytail: compares the whole document on every render; fine up to the 1000-line limit,
// track a dirty flag per edit if typing ever lags.
export const sameDraft = (a: PatternDraft, b: PatternDraft) =>
  JSON.stringify(a) === JSON.stringify(b);

// Ids are made here and never change afterwards: Progress points at Step ids (ADR 0002).
export const newStep = (): PatternLine => ({
  kind: "step",
  id: StepId.make(crypto.randomUUID()),
  text: "",
  repeat: 1,
});

export const newSection = (): PatternLine => ({
  kind: "section",
  id: SectionId.make(crypto.randomUUID()),
  title: "",
  count: 1,
  images: [],
});

/** Puts `line` after the one at `index`; -1 puts it first. */
export const insertLine = (
  lines: ReadonlyArray<PatternLine>,
  index: number,
  line: PatternLine,
): ReadonlyArray<PatternLine> => [...lines.slice(0, index + 1), line, ...lines.slice(index + 1)];

/** The end, exclusive, of the Section at `index` with its Steps. */
export const sectionEnd = (lines: ReadonlyArray<PatternLine>, index: number) => {
  let end = index + 1;
  while (lines[end]?.kind === "step") end++;
  return end;
};

/**
 * Moves the line at `index` one place up (-1) or down (1). A Step stays in its Section: at
 * either end of it, nothing moves. A Section moves with its Steps, past the Section next to it
 * and its Steps, never past the Steps before the first Section. Unchanged when nothing moves.
 */
export const moveLine = (
  lines: ReadonlyArray<PatternLine>,
  index: number,
  by: -1 | 1,
): ReadonlyArray<PatternLine> => {
  const line = lines[index];
  if (line === undefined) return lines;
  if (line.kind === "step") {
    const other = lines[index + by];
    return other?.kind === "step" ? lines.with(index, other).with(index + by, line) : lines;
  }
  const end = sectionEnd(lines, index);
  // The two Sections swapped, from `first` to `last`, with `middle` where the second starts.
  const swap = (first: number, middle: number, last: number) => [
    ...lines.slice(0, first),
    ...lines.slice(middle, last),
    ...lines.slice(first, middle),
    ...lines.slice(last),
  ];
  if (by === -1) {
    const previous = lines.findLastIndex((other, at) => at < index && other.kind === "section");
    return previous === -1 ? lines : swap(previous, index, end);
  }
  return lines[end]?.kind === "section" ? swap(index, end, sectionEnd(lines, end)) : lines;
};

// The way Steps read a label: regardless of case and spacing.
const normalizeLabel = (label: string) => label.trim().replace(/\s+/g, " ").toLowerCase();

export type YarnLabelError = "required" | "comma" | "taken";

/** Why the API would refuse a Pattern Yarn's label, if it would. */
export const yarnLabelError = (
  yarns: ReadonlyArray<YarnDraft>,
  yarn: YarnDraft,
): YarnLabelError | null => {
  const label = normalizeLabel(yarn.label);
  if (label === "") return "required";
  if (label.includes(",")) return "comma";
  return yarns.some((other) => other !== yarn && normalizeLabel(other.label) === label)
    ? "taken"
    : null;
};

/** The first of A, B, C… no Pattern Yarn uses yet. */
export const nextYarnLabel = (yarns: ReadonlyArray<YarnDraft>) => {
  const used = new Set(yarns.map((yarn) => normalizeLabel(yarn.label)));
  const letters = Array.from({ length: 26 }, (_, index) => String.fromCodePoint(65 + index));
  return letters.find((letter) => !used.has(letter.toLowerCase())) ?? "";
};

export const newYarn = (yarns: ReadonlyArray<YarnDraft>): YarnDraft => ({
  id: PatternYarnId.make(crypto.randomUUID()),
  label: nextYarnLabel(yarns),
  weight: "medium",
  color: null,
});

export const newAlias = (): AliasDraft => ({
  key: crypto.randomUUID(),
  name: "",
  definition: "",
  works: 1,
  makes: 1,
});

/**
 * Whether the API would take the draft. Grammar errors do not count: a Pattern can be saved
 * with them (ADR 0003).
 */
export const isSendable = (draft: PatternDraft) =>
  draft.name.trim() !== "" &&
  draft.lines.every((line) => line.kind === "step" || line.title.trim() !== "") &&
  draft.yarns.every((yarn) => yarnLabelError(draft.yarns, yarn) === null);

/** A number field's text as an integer within bounds; `min` when it is not a number. */
export const clampInt = (text: string, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.trunc(Number(text)) || min));
