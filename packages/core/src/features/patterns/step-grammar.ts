/**
 * The Step grammar (ADR 0003): parses the Steps of a Written Pattern, works out each Step's
 * Stitch count and row/round label, and checks that each Step works as many stitches as the
 * previous one left. Pure functions, shared by the editor and the API.
 *
 * # Syntax
 *
 * Keywords, Abbreviations, Alias names and Pattern Yarn labels match case-insensitively.
 * Whitespace between tokens is free. Counts are positive integers.
 *
 *     step      := item ("," item)*
 *     item      := stitch | group | "turn" | "join" | "join" SECTION | "MR" | "magic ring"
 *                | "fasten off" | "change to" YARN
 *     stitch    := COUNT? NAME COUNT? loop? countsAs? placement?     (at most one COUNT)
 *     NAME      := an Abbreviation that is a stitch, `<plain stitch>Ntog`, or an Alias name
 *     loop      := "BLO" | "FLO"
 *     countsAs  := "(" "counts as" ("st" | NAME) ")"                 (only after `ch`)
 *     group     := ("(" step ")" | "[" step "]") (times | placement)?
 *     times     := ("x" | "×") COUNT | COUNT "times"
 *     placement := "in next st" | "in next" COUNT "sts" | "in each of next" COUNT "sts"
 *                | "in first st" | "in last st"                      (same as "in next st")
 *                | "in same st" | "in same sp"
 *                | "in MR" | "in magic ring" | "in ring"
 *                | "in" "next"? "ch-" COUNT "sp" | "in next sp"
 *                | "in" ORDINAL "ch from hook" skipped?              (2nd, 3rd, 4th, …)
 *     skipped   := "(" "skipped chs count as" ("st" | NAME) ")"
 *                | "around" | "across" | "in each" ("st" | "ch") ("around" | "across")
 *                | "to last st" | "to last" COUNT "sts" | "in each st to last" (…same)
 *
 * After `sk` the word "in" is dropped: `sk`, `sk 2`, `sk next st`, `sk next 2 sts`,
 * `sk next ch-1 sp`. YARN and SECTION run to the end of the item. `turn`, `join`, `MR` and
 * `fasten off` are top-level only; `change to` may also appear in a group.
 *
 * # Stitch counting
 *
 * Every stitch NAME has `works` (stitches of the previous Step it uses up) and `makes` (stitches
 * it leaves). A Step is evaluated left to right against a pool: the stitches the previous Step
 * left. With n the COUNT (default 1), w `works` and m `makes`:
 *
 * - no placement: needs n·w, makes n·m (`2 sc` is one sc in each of the next 2 stitches).
 * - `in next k sts`: needs k, makes k·n·m (`2 dc in next st` needs 1, makes 2). Requires w = 1.
 * - `in same st|sp`, `in … sp`, `in MR|ring`: needs 0, makes n·m. Requires w ≤ 1. Chain spaces
 *   are not tracked.
 * - `in Nth ch from hook`: makes n·m, plus 1 with `(skipped chs count as dc)`. Needs N of a
 *   foundation chain; anywhere else it goes into chains just made and needs 0 (a picot:
 *   `ch 3, sl st in 3rd ch from hook`). Requires w ≤ 1.
 * - `around` / `across`: uses up everything left: t = left / w times, makes t·m. Requires
 *   w ≥ 1 and no COUNT: several in every stitch is written `2 dc in each st around`, which
 *   makes left·n·m and requires w = 1. `left` not divisible by w is `uneven-repeat`.
 * - `to last k sts`: the same, leaving k in the pool.
 *
 * A placement the stitch cannot take is `placement-not-allowed`.
 *
 * Chains: `ch` works 0 and makes 0, except
 * - a foundation chain: when there is nothing to work into (first Step of the Pattern or of a
 *   Section, after a lone `MR` Step or after `fasten off`) and the Step's first stitch is a
 *   plain top-level `ch N`, the pool becomes N if the chain is the Step's only stitch or group
 *   (the Step then leaves N) or if the Step has an `in Nth ch from hook` placement. Otherwise it
 *   is an ordinary chain, e.g. a turning chain on work picked up from elsewhere (`ch 1, sc 6`).
 * - a turning chain that counts: `ch 3 (counts as dc)` is a stitch that works 1 and makes 1, so
 *   it needs 1 on its own and 0 with a placement such as `in same sp`. It must be the Step's
 *   first stitch, top level, else `counts-as-misplaced`.
 *
 * Groups: no suffix is once; `x N` is N times; `around`/`across`/`to last k sts` repeat the group
 * until the pool is used up (`uneven-repeat` if a pass needs more than is left,
 * `repeat-works-nothing` if a pass uses nothing). With any other placement the whole group goes
 * into each place (`(2 dc, ch 1, 2 dc) in next st` needs 1, makes 4): its stitches must have
 * no placement of their own and w ≤ 1, nested groups may only be plain or `x N`. That includes
 * the `in each …` forms: `(sc, dc) in each st around` puts both in every stitch left, whereas
 * `(sc, dc) around` alternates them.
 *
 * A Step containing `MR` or `in MR|ring` starts a piece: it is not checked against the pool and
 * has no foundation chain. A Step with no stitch other than plain chains (`turn`,
 * `change to B`, `ch 1, turn`), when it is not a foundation chain, leaves what the previous one
 * left. A Step containing `fasten off` may leave stitches unworked: they stay in
 * its count, and nothing is left to work into afterwards. Otherwise an
 * item needing more than is left is `too-many-stitches`, and a Step ending with stitches left is
 * `stitches-left`. When nothing came before (and no foundation chain), nothing is checked, but
 * `around`/`across`/`to last` are `nothing-to-work-into`. After a Step with errors the pool is
 * unknown: following Steps are not checked and their count is null until one starts afresh.
 *
 * A Repeat of N evaluates the Step N times, each against what the previous time left.
 *
 * Joining pieces: when a Section ends, its last piece is kept under its title: the count of the
 * Step that fastened it off, else what its last Step left, times the Section's count (Legs × 2
 * keeps both legs). `join <Section title>` adds that piece to what the Step works into, before
 * its items and on the first Repeat only; with nothing else to work into, the pool is the
 * joined piece alone. Several pieces take several items: `join Right leg, join Left leg`. The
 * title matches a Section that ended before the Step, as Pattern Yarn labels do, else it is
 * `unknown-section`; a Section joined a second time is `section-already-joined`. Steps before
 * the first Section and Sections that leave nothing cannot be joined, and an unknown piece
 * leaves the Step uncounted. A Step that only joins leaves the joined stitches.
 *
 * Limits, so that untrusted text cannot hang or crash the engine: a COUNT is at most 10 000,
 * groups nest at most 20 deep, and a Step that takes more than a million item evaluations over
 * its Repeats, or whose count leaves the safe integers, is `too-large`.
 *
 * Aliases are used like stitches. One with a definition takes its works/makes from evaluating
 * the definition (Abbreviations only) against an unlimited pool; the definition may not use
 * `around`, `across`, `to last`, `turn`, `join`, `MR`, `in MR|ring`, `fasten off`, `change to`
 * or `counts as` (`not-allowed-in-alias`). `in Nth ch from hook` needs 0 there. A name is at
 * most 100 characters, made of words of letters, digits and hyphens that each start with a
 * letter; it may not be an Abbreviation, an Abbreviation followed by digits (`ch3`), nor contain
 * a word the grammar uses (turn, join, MR, in, next, around, x, BLO, …) (`invalid`), nor be an
 * earlier Alias (`taken`). Only valid Aliases are looked up in Steps. A declared works/makes is
 * an integer from 0 to 10 000. `<plain stitch>Ntog` takes any N ≥ 2.
 *
 * # Labels
 *
 * `around`, `MR`, `in MR|ring` or `join` (with or without a Section) make a Step a round;
 * otherwise `turn` or `across` make it a row; otherwise it takes the kind of the previous
 * labelled Step of its Section, or of the next one if none came before, and has no label when
 * nothing in its Section says which. A Step
 * with no stitch other than plain chains (a foundation chain, `ch 1, turn`, a lone `MR` or
 * `fasten off`) has no label, though its wording still tells its neighbours their kind. Rounds
 * and rows share one numbering: labelled Steps are numbered from 1 in each Section, a Repeat of
 * N taking N numbers.
 *
 * # Error positions
 *
 * `start`/`end` are UTF-16 offsets into the Step's text (the Alias's definition for Alias
 * errors), end exclusive. An item's span runs from its first to its last token.
 */

import type { Pool } from "./step-evaluator.ts";
import type { Lexicon, Meaning } from "./step-lexicon.ts";
import type { Item, ParsedStep, Span } from "./step-parser.ts";

import { evaluateStep, measure, newBudget } from "./step-evaluator.ts";
import {
  ABBREVIATIONS_ONLY,
  MAX_COUNT,
  isAliasName,
  makeLexicon,
  normalize,
} from "./step-lexicon.ts";
import { parseStep, walk } from "./step-parser.ts";

export interface PatternSource {
  readonly lines: ReadonlyArray<SectionSource | StepSource>;
  readonly aliases: ReadonlyArray<AliasSource>;
  /** Pattern Yarn labels; the first is in use when the Pattern starts. */
  readonly yarns: ReadonlyArray<string>;
}

export interface SectionSource {
  readonly kind: "section";
  readonly title: string;
  /** How many times the Section is worked; 1 when missing. */
  readonly count?: number;
}

export interface StepSource {
  readonly kind: "step";
  readonly text: string;
  readonly repeat: number;
}

export type AliasSource =
  | { readonly name: string; readonly definition: string }
  | { readonly name: string; readonly works: number; readonly makes: number };

export type StepError = Span &
  (
    | {
        readonly code:
          | "empty-step" // the whole text
          | "unexpected-text" // everything in the item after the part that parsed; a stray comma
          | "invalid-count" // the number: 0, above 10 000, or a second COUNT
          | "too-large" // the opening bracket of a group nested too deep; else the whole trimmed text
          | "unclosed-group" // the opening bracket
          | "unmatched-close" // the closing bracket
          | "empty-group" // from the opening to the closing bracket
          | "placement-not-allowed" // the placement; the inner stitch when it works 2 or more
          | "counts-as-misplaced" // the parenthesised `(counts as …)`
          | "not-allowed-in-group" // the item
          | "not-allowed-in-alias" // the item, or the placement
          | "nothing-to-work-into" // the item
          | "repeat-works-nothing"; // the group
      }
    | { readonly code: "unknown-abbreviation"; readonly name: string } // the word
    | { readonly code: "not-a-stitch"; readonly name: string } // a CYC term that is not worked
    | { readonly code: "broken-alias"; readonly name: string } // an Alias that has errors
    | { readonly code: "unknown-yarn"; readonly label: string } // the label
    | { readonly code: "unknown-section"; readonly label: string } // the label
    | { readonly code: "section-already-joined"; readonly label: string } // the label
    | { readonly code: "too-many-stitches"; readonly needs: number; readonly left: number } // the item
    | { readonly code: "uneven-repeat"; readonly left: number } // the item
    | { readonly code: "stitches-left"; readonly left: number } // the whole trimmed text
  );

export interface StepLabel {
  readonly kind: "round" | "row";
  readonly from: number;
  readonly to: number;
}

export interface SectionAnalysis {
  readonly kind: "section";
}

export interface StepAnalysis {
  readonly kind: "step";
  readonly label: StepLabel | null;
  /** The Stitch count after the last Repeat; null when the Step has errors or it is unknown. */
  readonly count: number | null;
  /** The Pattern Yarn in use when the Step ends, as declared; null when none is declared. */
  readonly yarn: string | null;
  /** Sorted by `start`. */
  readonly errors: ReadonlyArray<StepError>;
}

export interface AliasAnalysis {
  readonly works: number | null;
  readonly makes: number | null;
  readonly nameError: "invalid" | "taken" | null;
  readonly errors: ReadonlyArray<StepError>;
}

export interface PatternAnalysis {
  /** One entry per source line, in order. */
  readonly lines: ReadonlyArray<SectionAnalysis | StepAnalysis>;
  /** One entry per source Alias, in order. */
  readonly aliases: ReadonlyArray<AliasAnalysis>;
}

const BROKEN: Meaning = { kind: "broken-alias" };

const analyzeAlias = (source: AliasSource): Pick<AliasAnalysis, "works" | "makes" | "errors"> => {
  if (!("definition" in source)) {
    const valid = [source.works, source.makes].every(
      (n) => Number.isInteger(n) && n >= 0 && n <= MAX_COUNT,
    );
    return { works: valid ? source.works : null, makes: valid ? source.makes : null, errors: [] };
  }
  const context = { lexicon: ABBREVIATIONS_ONLY, yarns: [], sections: [], alias: true };
  const definition = parseStep(source.definition, context);
  if (definition.errors.length > 0) return { works: null, makes: null, errors: definition.errors };
  const measured = measure(definition);
  return "code" in measured
    ? { works: null, makes: null, errors: [measured] }
    : { ...measured, errors: [] };
};

/** The Aliases' analyses and the lexicon Steps are read with: Abbreviations plus valid Aliases. */
export const analyzeAliases = (
  sources: ReadonlyArray<AliasSource>,
): { readonly aliases: ReadonlyArray<AliasAnalysis>; readonly lexicon: Lexicon } => {
  // Only valid names get a meaning: an invalid or taken one must not change how Steps read.
  const meanings = new Map<string, Meaning>();
  const aliases = sources.map((source): AliasAnalysis => {
    const valid = isAliasName(source.name);
    const name = valid ? normalize(source.name) : "";
    const nameError = !valid ? "invalid" : meanings.has(name) ? "taken" : null;
    const { works, makes, errors } = analyzeAlias(source);
    const sound = works !== null && makes !== null;
    if (nameError === null) meanings.set(name, sound ? { kind: "stitch", works, makes } : BROKEN);
    return sound && nameError === null
      ? { works, makes, nameError, errors }
      : { works: null, makes: null, nameError, errors };
  });
  return { aliases, lexicon: makeLexicon(meanings) };
};

/** What a Step has to work into: stitches, nothing yet, or no telling. */
type StepPool = Pool | "nothing" | "unknown";

interface Counted {
  readonly count: number | null;
  readonly pool: StepPool;
  readonly error: StepError | null;
}

/** `joined`: the stitches of the pieces the Step joins, null when it joins none. */
const countStep = (
  step: ParsedStep,
  repeat: number,
  pool: StepPool,
  joined: number | "unknown" | null,
): Counted => {
  // Whatever went wrong before it, `fasten off` ends the piece: the next Step starts another.
  const uncounted = { count: null, pool: step.fastensOff ? "nothing" : "unknown" } as const;
  if (step.errors.length > 0) return { ...uncounted, error: null };
  if ((pool === "unknown" || joined === "unknown") && !step.startsPiece) {
    return { ...uncounted, error: null };
  }
  const budget = newBudget();
  let into = typeof pool === "object" ? pool : null;
  // The joined pieces are worked into along with the previous Step, on the first Repeat only.
  if (typeof joined === "number") into = { left: (into?.left ?? 0) + joined, isFoundation: false };
  for (let time = 1; ; time++) {
    const evaluation = evaluateStep(step, into, budget);
    if ("code" in evaluation) return { ...uncounted, error: evaluation };
    const { count, leaves } = evaluation;
    // Once a Repeat leaves what it started from, the following ones can only do the same.
    const settled = leaves?.left === into?.left && leaves?.isFoundation === into?.isFoundation;
    if (time === repeat || settled) return { count, pool: leaves ?? "nothing", error: null };
    into = leaves;
  }
};

const shapeOf = (items: ReadonlyArray<Item>): StepLabel["kind"] | null => {
  let shape: StepLabel["kind"] | null = null;
  for (const item of walk(items)) {
    const placement = item.kind === "stitch" || item.kind === "group" ? item.placement : null;
    const placed = placement?.kind === "rest" ? placement.shape : null;
    if (item.kind === "join" || item.kind === "magic-ring" || placement?.kind === "ring") {
      return "round";
    }
    if (placed === "round") return "round";
    if (item.kind === "turn" || placed === "row") shape = "row";
  }
  return shape;
};

interface Labelled {
  readonly shape: StepLabel["kind"] | null;
  readonly repeat: number;
  /** False for a Step that works no stitch: it takes no label, but still tells its kind. */
  readonly numbered: boolean;
}

const labelSection = (steps: ReadonlyArray<Labelled>): Array<StepLabel | null> => {
  // Steps before the first one that says round or row take its kind.
  let kind = steps.find((step) => step.shape !== null)?.shape ?? null;
  let next = 1;
  return steps.map((step) => {
    kind = step.shape ?? kind;
    if (kind === null || !step.numbered) return null;
    const from = next;
    next += step.repeat;
    return { kind, from, to: next - 1 };
  });
};

export const analyzePattern = (pattern: PatternSource): PatternAnalysis => {
  const { aliases, lexicon } = analyzeAliases(pattern.aliases);
  // The last piece of each Section that ended, by normalized title, as many times as it is worked.
  const pieces = new Map<string, number | "unknown">();
  const joinedSections = new Set<string>();
  let title: string | null = null;
  let times = 1;
  let piece: number | "unknown" | null = null;
  const endSection = () => {
    if (title !== null && piece !== null) {
      pieces.set(title, piece === "unknown" ? piece : piece * times);
      // A later Section of the same title makes a new piece, free to be joined.
      joinedSections.delete(title);
    }
  };

  let pool: StepPool = "nothing";
  let yarn = pattern.yarns[0] ?? null;
  const sections: Array<Array<Labelled>> = [[]];
  const lines = pattern.lines.map((line): SectionAnalysis | Omit<StepAnalysis, "label"> => {
    if (line.kind === "section") {
      endSection();
      title = normalize(line.title);
      const count = line.count ?? 1;
      times = Number.isInteger(count) && count >= 1 ? count : 1;
      piece = null;
      pool = "nothing";
      sections.push([]);
      return { kind: "section" };
    }
    const context = { lexicon, yarns: pattern.yarns, sections: [...pieces.keys()], alias: false };
    const parsed = parseStep(line.text, context);
    // A Section is joined once: its piece is then part of another. A Step that does not parse, or
    // a join refused in a group, joins nothing.
    let joined: number | "unknown" | null = null;
    const joinErrors: Array<StepError> = [];
    for (const item of parsed.errors.length > 0 ? [] : parsed.items) {
      if (item.kind !== "join" || item.section === null) continue;
      const { title: joining, start, end } = item.section;
      if (joinedSections.has(joining)) {
        const label = line.text.slice(start, end);
        joinErrors.push({ code: "section-already-joined", label, start, end });
        continue;
      }
      joinedSections.add(joining);
      const size = pieces.get(joining)!;
      joined = joined === "unknown" || size === "unknown" ? "unknown" : (joined ?? 0) + size;
    }
    const step =
      joinErrors.length === 0
        ? parsed
        : {
            ...parsed,
            errors: [...parsed.errors, ...joinErrors].toSorted((a, b) => a.start - b.start),
          };
    const repeat = Number.isInteger(line.repeat) && line.repeat >= 1 ? line.repeat : 1;
    const counted = countStep(step, repeat, pool, joined);
    pool = counted.pool;
    if (step.fastensOff) piece = counted.count ?? "unknown";
    else if (pool !== "nothing") piece = pool === "unknown" ? pool : pool.left;
    for (const item of walk(step.items)) {
      if (item.kind === "change-yarn") yarn = item.yarn ?? yarn;
    }
    // A Step with errors may have lost its stitches to them: it keeps its number meanwhile.
    const numbered = step.worksStitches || step.errors.length > 0;
    sections.at(-1)!.push({ shape: shapeOf(step.items), repeat, numbered });
    const errors = counted.error === null ? step.errors : [counted.error];
    return { kind: "step", count: counted.count, yarn, errors };
  });

  const labels = sections.flatMap(labelSection);
  let step = 0;
  return {
    lines: lines.map((line) =>
      line.kind === "section"
        ? line
        : {
            kind: "step",
            label: labels[step++],
            count: line.count,
            yarn: line.yarn,
            errors: line.errors,
          },
    ),
    aliases,
  };
};
