import type { StepError } from "./step-grammar.ts";
import type { Lexicon, Phrase } from "./step-lexicon.ts";

import { MAX_COUNT, normalize } from "./step-lexicon.ts";

export interface Span {
  readonly start: number;
  readonly end: number;
}

type Place =
  | { readonly kind: "next"; readonly count: number }
  /** `in same st`, `in same sp` and chain spaces: nothing of the previous Step is used. */
  | { readonly kind: "nowhere" }
  | { readonly kind: "ring" }
  /** `skippedCount`: the chains skipped stand for one more stitch. */
  | { readonly kind: "ch-from-hook"; readonly ordinal: number; readonly skippedCount: boolean }
  /**
   * `around`, `across` and `to last`: everything left but `leaving`. With `each` (`in each st
   * around`) a group goes into every stitch instead of being repeated over them.
   */
  | {
      readonly kind: "rest";
      readonly each: boolean;
      readonly leaving: number;
      readonly shape: "round" | "row" | null;
    };

export type Placement = Span & Place;

export interface Stitch extends Span {
  readonly kind: "stitch";
  readonly count: number;
  readonly works: number;
  readonly makes: number;
  /** A `ch` that does not count as a stitch: the only thing a foundation chain can be. */
  readonly chain: boolean;
  readonly placement: Placement | null;
}

export interface Group extends Span {
  readonly kind: "group";
  readonly items: ReadonlyArray<Item>;
  readonly times: number;
  readonly placement: Placement | null;
}

export type Item =
  | Stitch
  | Group
  | (Span & { readonly kind: "turn" | "magic-ring" | "fasten-off" })
  /** `section`: for `join <Section title>`, the title as normalized and where it is written. */
  | (Span & { readonly kind: "join"; readonly section: (Span & { readonly title: string }) | null })
  /** `yarn` is the Pattern Yarn as declared, null when it is not. */
  | (Span & { readonly kind: "change-yarn"; readonly yarn: string | null });

export interface ParsedStep {
  readonly items: ReadonlyArray<Item>;
  /** Sorted by `start`. */
  readonly errors: ReadonlyArray<StepError>;
  /** The text without its surrounding whitespace. */
  readonly span: Span;
  /** Has `MR` or `in MR|ring`: there is no previous Step to work into. */
  readonly startsPiece: boolean;
  readonly fastensOff: boolean;
  /** Has an `in Nth ch from hook` placement, which makes a first chain a foundation chain. */
  readonly worksFromHook: boolean;
  /** Has a stitch other than plain chains: without one, a Step leaves the work as it was. */
  readonly worksStitches: boolean;
}

export interface ParseContext {
  readonly lexicon: Lexicon;
  readonly yarns: ReadonlyArray<string>;
  /** The normalized titles of the Sections that ended before the Step: those it can join. */
  readonly sections: ReadonlyArray<string>;
  /** Whether the text is an Alias's definition, which allows less than a Step. */
  readonly alias: boolean;
}

export const isPlainChain = (item: Item): item is Stitch =>
  item.kind === "stitch" && item.chain && item.placement === null;

/** Every item of the Step, those inside groups included, in the order they are written. */
export function* walk(items: ReadonlyArray<Item>): Generator<Item> {
  for (const item of items) {
    yield item;
    if (item.kind === "group") yield* walk(item.items);
  }
}

const WORD_END = String.raw`(?![\p{L}\d-])`;
const WORD = /[^\s,()[\]]+/y;
const DIGITS = /\d+/y;
const TIMES_SIGN = /[x×]\s*(?=\d)/iy;
const TIMES_WORD = new RegExp(String.raw`\d+\s*times` + WORD_END, "iuy");
/** How deep groups may nest: bounds the recursion of everything that walks them. */
const MAX_DEPTH = 20;
const CHAIN_SPACE = /ch-(?=\d)/iy;
const ORDINAL = new RegExp(String.raw`\d+(?:st|nd|rd|th)` + WORD_END, "iuy");
const ORDINAL_SUFFIX = /st|nd|rd|th/iy;

const CLOSING: Readonly<Record<string, string>> = { "(": ")", "[": "]" };

const phrases = new Map<Phrase, RegExp>();

/** Matches the words of a phrase, however much whitespace separates them. */
const phrase = (words: Phrase): RegExp => {
  let pattern = phrases.get(words);
  if (pattern === undefined) {
    pattern = new RegExp(words.replaceAll(" ", String.raw`\s+`) + WORD_END, "iuy");
    phrases.set(words, pattern);
  }
  return pattern;
};

/** Whether a stitch working `works` stitches, `count` times, can go where the placement says. */
const fits = (placement: Placement, works: number, count: number): boolean => {
  if (placement.kind === "next") return works === 1;
  // Several in every stitch left has to say so: `2 dc in each st around`.
  if (placement.kind === "rest") return count === 1 ? works >= 1 : placement.each && works === 1;
  return works <= 1;
};

/** What the evaluation of a Step asks of it on every Repeat, worked out once. */
const traitsOf = (
  items: ReadonlyArray<Item>,
): Pick<ParsedStep, "startsPiece" | "fastensOff" | "worksFromHook" | "worksStitches"> => {
  const placements = new Set(
    Array.from(walk(items), (item) =>
      item.kind === "stitch" || item.kind === "group" ? item.placement?.kind : undefined,
    ),
  );
  return {
    startsPiece: placements.has("ring") || items.some((item) => item.kind === "magic-ring"),
    fastensOff: items.some((item) => item.kind === "fasten-off"),
    worksFromHook: placements.has("ch-from-hook"),
    worksStitches: items.some(
      (item) => item.kind === "group" || (item.kind === "stitch" && !isPlainChain(item)),
    ),
  };
};

export const parseStep = (text: string, context: ParseContext): ParsedStep => {
  const errors: Array<StepError> = [];
  let pos = 0;
  /** Where the last token read ends: the end of the item being parsed. */
  let tokenEnd = 0;
  let depth = 0;
  let stitchSeen = false;

  const skipSpace = () => {
    while (/\s/.test(text.charAt(pos))) pos++;
  };

  /** Whether the pattern comes next; the whitespace before it is then skipped. */
  const peek = (pattern: RegExp): boolean => {
    const from = pos;
    skipSpace();
    pattern.lastIndex = pos;
    if (pattern.test(text)) return true;
    pos = from;
    return false;
  };

  const match = (pattern: RegExp): string | undefined => {
    if (!peek(pattern)) return undefined;
    const start = pos;
    pos = pattern.lastIndex;
    tokenEnd = pos;
    return text.slice(start, pos);
  };

  const eat = (words: Phrase): boolean => match(phrase(words)) !== undefined;

  /** Tries a piece of syntax, leaving no trace of it when it is not there. */
  const attempt = <A>(parse: () => A | undefined): A | undefined => {
    const saved = { pos, tokenEnd, errors: errors.length };
    const result = parse();
    if (result === undefined) {
      pos = saved.pos;
      tokenEnd = saved.tokenEnd;
      errors.length = saved.errors;
    }
    return result;
  };

  /** Reads an opening parenthesis and the phrase after it, or nothing. */
  const opens = (words: Phrase): boolean =>
    attempt(() => {
      skipSpace();
      if (text.charAt(pos) !== "(") return undefined;
      pos++;
      return eat(words) || undefined;
    }) === true;

  /** Moves to the end of the item: the next comma or closing bracket of the current group. */
  const skipItem = () => {
    for (let nested = 0; pos < text.length; pos++) {
      const char = text.charAt(pos);
      if (char === "(" || char === "[") nested++;
      else if (nested === 0 && (char === "," || char === ")" || char === "]")) return;
      else if (char === ")" || char === "]") nested--;
    }
  };

  const count = (): (Span & { readonly value: number }) | undefined => {
    const digits = match(DIGITS);
    if (digits === undefined) return undefined;
    const span = { start: pos - digits.length, end: pos };
    const value = Number(digits);
    if (value >= 1 && value <= MAX_COUNT) return { ...span, value };
    errors.push({ code: "invalid-count", ...span });
    return { ...span, value: 1 };
  };

  const restPlacement = (each: boolean): Place | undefined => {
    if (eat("around")) return { kind: "rest", each, leaving: 0, shape: "round" };
    if (eat("across")) return { kind: "rest", each, leaving: 0, shape: "row" };
    if (eat("to last st")) return { kind: "rest", each, leaving: 1, shape: null };
    if (!eat("to last")) return undefined;
    const leaving = count();
    if (leaving === undefined || !(eat("sts") || eat("st"))) return undefined;
    return { kind: "rest", each, leaving: leaving.value, shape: null };
  };

  /** The `(skipped chs count as …)` after `ch from hook`; anything else there is left unread. */
  const skippedCount = (): true | undefined => {
    if (!opens("skipped chs count as")) return undefined;
    if (!eat("st")) {
      skipSpace();
      const name = context.lexicon.lookup(text, pos);
      if (name?.meaning.kind !== "stitch") return undefined;
      pos = name.end;
    }
    skipSpace();
    if (text.charAt(pos) !== ")") return undefined;
    tokenEnd = ++pos;
    return true;
  };

  const nextStitches = (): Place | undefined => {
    const stitches = count();
    if (stitches === undefined || !(eat("sts") || eat("st"))) return undefined;
    return { kind: "next", count: stitches.value };
  };

  const chainSpace = (): boolean =>
    match(CHAIN_SPACE) !== undefined && count() !== undefined && eat("sp");

  const placementWords = (afterSkip: boolean): Place | undefined => {
    const rest = attempt(() => restPlacement(false));
    if (rest !== undefined) return rest;
    // After `sk` the word "in" is dropped: `sk next 2 sts`.
    if (!eat("in") && !(afterSkip && peek(phrase("next")))) return undefined;
    if (eat("each st") || eat("each ch")) return restPlacement(true);
    if (eat("each of next")) return nextStitches();
    if (eat("next st") || eat("first st") || eat("last st")) return { kind: "next", count: 1 };
    if (eat("same st") || eat("same sp") || eat("next sp")) return { kind: "nowhere" };
    if (eat("MR") || eat("magic ring") || eat("ring")) return { kind: "ring" };
    if (peek(ORDINAL)) {
      const ordinal = count()!;
      match(ORDINAL_SUFFIX);
      if (!eat("ch from hook")) return undefined;
      const skipped = attempt(skippedCount) ?? false;
      return { kind: "ch-from-hook", ordinal: ordinal.value, skippedCount: skipped };
    }
    if (attempt(() => chainSpace() || undefined)) return { kind: "nowhere" };
    if (!eat("next")) return undefined;
    if (attempt(() => chainSpace() || undefined)) return { kind: "nowhere" };
    return nextStitches();
  };

  const placement = (afterSkip: boolean): Placement | null => {
    skipSpace();
    const start = pos;
    const words = attempt(() => placementWords(afterSkip));
    if (words === undefined) return null;
    const placed = { ...words, start, end: tokenEnd };
    if (context.alias && (placed.kind === "rest" || placed.kind === "ring")) {
      errors.push({ code: "not-allowed-in-alias", start, end: tokenEnd });
    }
    return placed;
  };

  /** The parenthesised `(counts as …)` after a stitch, if there is one. */
  const countsAs = (): Span | undefined => {
    skipSpace();
    const start = pos;
    if (!opens("counts as")) return undefined;
    let named = true;
    if (!eat("st")) {
      skipSpace();
      const name = context.lexicon.lookup(text, pos);
      if (name === undefined) {
        const word = match(WORD);
        if (word === undefined) named = false;
        else {
          errors.push({
            code: "unknown-abbreviation",
            name: word,
            start: pos - word.length,
            end: pos,
          });
        }
      } else {
        const span = { start: pos, end: name.end };
        pos = name.end;
        tokenEnd = pos;
        if (name.meaning.kind !== "stitch") {
          const code = name.meaning.kind === "term" ? "not-a-stitch" : "broken-alias";
          errors.push({ code, name: text.slice(span.start, span.end), ...span });
        }
      }
    }
    skipSpace();
    if (text.charAt(pos) === ")") tokenEnd = ++pos;
    else errors.push({ code: "unclosed-group", start, end: start + 1 });
    if (!named) errors.push({ code: "unexpected-text", start, end: tokenEnd });
    return { start, end: tokenEnd };
  };

  const stitch = (start: number): Stitch | undefined => {
    const before = count();
    skipSpace();
    const name = context.lexicon.lookup(text, pos);
    if (name === undefined) {
      const word = match(WORD);
      if (word === undefined) errors.push({ code: "unexpected-text", start, end: tokenEnd });
      else {
        errors.push({
          code: "unknown-abbreviation",
          name: word,
          start: pos - word.length,
          end: pos,
        });
      }
      skipItem();
      return undefined;
    }
    const written = { name: text.slice(pos, name.end), start: pos, end: name.end };
    pos = name.end;
    tokenEnd = pos;
    if (name.meaning.kind === "term") {
      errors.push({ code: "not-a-stitch", ...written });
      skipItem();
      return undefined;
    }
    if (name.meaning.kind === "broken-alias") errors.push({ code: "broken-alias", ...written });
    // What a broken Alias works and makes does not matter: a Step with errors is not counted.
    const { works, makes } = name.meaning.kind === "stitch" ? name.meaning : { works: 1, makes: 1 };

    const after = count();
    if (before !== undefined && after !== undefined) {
      errors.push({ code: "invalid-count", start: after.start, end: after.end });
    }
    if (!eat("BLO")) eat("FLO");
    const counting = countsAs();
    const placed = placement(name.word === "sk");
    const span = { start, end: tokenEnd };

    const isFirstStitch = depth === 0 && !stitchSeen;
    stitchSeen = true;
    const item: Stitch =
      counting === undefined
        ? {
            kind: "stitch",
            ...span,
            count: (before ?? after)?.value ?? 1,
            works,
            makes,
            chain: name.word === "ch",
            placement: placed,
          }
        : // The chain stands for one stitch, however many chains it is made of.
          {
            kind: "stitch",
            ...span,
            count: 1,
            works: 1,
            makes: 1,
            chain: false,
            placement: placed,
          };
    if (counting !== undefined) {
      if (context.alias) errors.push({ code: "not-allowed-in-alias", ...span });
      else if (name.word !== "ch" || !isFirstStitch) {
        errors.push({ code: "counts-as-misplaced", ...counting });
      }
    }
    if (placed !== null && !fits(placed, item.works, item.count)) {
      errors.push({ code: "placement-not-allowed", start: placed.start, end: placed.end });
    }
    return item;
  };

  /** A group put into a place: nothing in it may go elsewhere or work several stitches. */
  const checkPlacedGroup = (items: ReadonlyArray<Item>) => {
    for (const item of items) {
      if (item.kind !== "stitch" && item.kind !== "group") continue;
      const misplaced = item.placement ?? (item.kind === "stitch" && item.works > 1 ? item : null);
      if (misplaced !== null) {
        errors.push({ code: "placement-not-allowed", start: misplaced.start, end: misplaced.end });
      } else if (item.kind === "group") checkPlacedGroup(item.items);
    }
  };

  const times = (): number | undefined => {
    if (match(TIMES_SIGN) !== undefined) return count()!.value;
    if (!peek(TIMES_WORD)) return undefined;
    const repeats = count()!;
    eat("times");
    return repeats.value;
  };

  const group = (start: number): Group => {
    const errorsBefore = errors.length;
    const opening = text.charAt(pos);
    tokenEnd = ++pos;
    depth++;
    const items = itemList();
    depth--;
    stitchSeen = true;
    if (text.charAt(pos) !== CLOSING[opening]) {
      errors.push({ code: "unclosed-group", start, end: start + 1 });
    } else {
      tokenEnd = ++pos;
      if (items.length === 0 && errors.length === errorsBefore) {
        errors.push({ code: "empty-group", start, end: pos });
      }
    }
    const repeats = times();
    const placed = repeats === undefined ? placement(false) : null;
    if (placed !== null && (placed.kind !== "rest" || placed.each)) checkPlacedGroup(items);
    return {
      kind: "group",
      start,
      end: tokenEnd,
      items,
      times: repeats ?? 1,
      placement: placed,
    };
  };

  const changeYarn = (start: number): Item => {
    skipSpace();
    const labelStart = pos;
    skipItem();
    const label = text.slice(labelStart, pos).trimEnd();
    if (label !== "") tokenEnd = labelStart + label.length;
    const yarn =
      label === ""
        ? undefined
        : context.yarns.find((declared) => normalize(declared) === normalize(label));
    if (yarn === undefined && !context.alias) {
      const span = label === "" ? { start, end: tokenEnd } : { start: labelStart, end: tokenEnd };
      errors.push({ code: "unknown-yarn", label, ...span });
    }
    return { kind: "change-yarn", start, end: tokenEnd, yarn: yarn ?? null };
  };

  /** `join`, or `join <Section title>` when a title follows on the same item. */
  const join = (start: number): Item => {
    skipSpace();
    const labelStart = pos;
    skipItem();
    const label = text.slice(labelStart, pos).trimEnd();
    if (label === "") return { kind: "join", start, end: tokenEnd, section: null };
    tokenEnd = labelStart + label.length;
    const span = { start: labelStart, end: tokenEnd };
    const title = normalize(label);
    const known = context.sections.includes(title);
    if (!known && !context.alias) errors.push({ code: "unknown-section", label, ...span });
    return { kind: "join", start, end: tokenEnd, section: known ? { title, ...span } : null };
  };

  const item = (): Item | undefined => {
    const start = pos;
    if (text.charAt(pos) in CLOSING) {
      if (depth < MAX_DEPTH) return group(start);
      errors.push({ code: "too-large", start, end: start + 1 });
      skipItem();
      return undefined;
    }
    const kind = eat("turn")
      ? "turn"
      : eat("join")
        ? "join"
        : eat("MR") || eat("magic ring")
          ? "magic-ring"
          : eat("fasten off")
            ? "fasten-off"
            : eat("change to")
              ? "change-yarn"
              : undefined;
    if (kind === undefined) return stitch(start);
    const parsed: Item =
      kind === "change-yarn"
        ? changeYarn(start)
        : kind === "join"
          ? join(start)
          : { kind, start, end: tokenEnd };
    if (context.alias) {
      errors.push({ code: "not-allowed-in-alias", start, end: parsed.end });
    } else if (depth > 0 && kind !== "change-yarn") {
      errors.push({ code: "not-allowed-in-group", start, end: parsed.end });
    }
    return parsed;
  };

  /** The items up to the end of the text or of the group, reporting what sits between them. */
  function itemList(): Array<Item> {
    const items: Array<Item> = [];
    const strayCommas = new Set<number>();
    let expectsItem = true;
    let lastComma: number | undefined;
    for (;;) {
      skipSpace();
      const char = text.charAt(pos);
      if (char === "") break;
      if (char === ")" || char === "]") {
        if (depth > 0) break;
        errors.push({ code: "unmatched-close", start: pos, end: pos + 1 });
        pos++;
      } else if (char === ",") {
        if (expectsItem) strayCommas.add(pos);
        expectsItem = true;
        lastComma = pos++;
      } else if (expectsItem) {
        const parsed = item();
        if (parsed !== undefined) items.push(parsed);
        expectsItem = false;
      } else {
        const start = pos;
        skipItem();
        const unexpected = text.slice(start, pos).trimEnd();
        errors.push({ code: "unexpected-text", start, end: start + unexpected.length });
      }
    }
    if (expectsItem && lastComma !== undefined) strayCommas.add(lastComma);
    for (const comma of strayCommas) {
      errors.push({ code: "unexpected-text", start: comma, end: comma + 1 });
    }
    return items;
  }

  const trimmed = text.trim();
  const start = text.indexOf(trimmed);
  const span = { start, end: start + trimmed.length };
  if (trimmed === "") errors.push({ code: "empty-step", start: 0, end: text.length });
  const items = trimmed === "" ? [] : itemList();
  return { items, errors: errors.toSorted((a, b) => a.start - b.start), span, ...traitsOf(items) };
};
