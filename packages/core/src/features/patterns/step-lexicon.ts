import { ABBREVIATIONS } from "./abbreviations.ts";

/** What a name stands for where a Step expects a stitch. */
export type Meaning =
  | { readonly kind: "stitch"; readonly works: number; readonly makes: number }
  | { readonly kind: "term" }
  | { readonly kind: "broken-alias" };

export interface Lexicon {
  /** The longest name starting at `at`; `word` is its normalized spelling. */
  readonly lookup: (
    text: string,
    at: number,
  ) => { readonly meaning: Meaning; readonly word: string; readonly end: number } | undefined;
}

/** Counts above this are refused, so that looping over them stays cheap. */
export const MAX_COUNT = 10_000;

const MAX_NAME_LENGTH = 100;

/**
 * Every phrase the parser reads besides names and numbers. The parser can only ask for these,
 * and an Alias name may not contain any of their words, so the two cannot drift apart.
 */
export const PHRASES = [
  "turn",
  "join",
  "MR",
  "magic ring",
  "fasten off",
  "change to",
  "BLO",
  "FLO",
  "counts as",
  "skipped chs count as",
  "x",
  "times",
  "in",
  "next",
  "next st",
  "first st",
  "last st",
  "next sp",
  "same st",
  "same sp",
  "each st",
  "each ch",
  "each of next",
  "ring",
  "ch from hook",
  "around",
  "across",
  "to last",
  "to last st",
  "st",
  "sts",
  "sp",
] as const;

export type Phrase = (typeof PHRASES)[number];

/** NFC, lower-cased and single-spaced: how names and Pattern Yarn labels are compared. */
export const normalize = (text: string): string =>
  text.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

const GRAMMAR_WORDS = new Set(PHRASES.flatMap((phrase) => normalize(phrase).split(" ")));

const ABBREVIATION_MEANINGS = new Map<string, Meaning>(
  ABBREVIATIONS.map(({ abbreviation, stitch }) => [
    normalize(abbreviation),
    stitch === null ? { kind: "term" } : { kind: "stitch", ...stitch },
  ]),
);

const RUN = /[\p{L}\d-]+/uy;
const NEXT_RUN = /\s+([\p{L}\d-]+)/uy;
const TOGETHER = /^([\p{L}-]+?)([1-9]\d*)tog$/u;

/** `<plain stitch>Ntog`: N stitches worked together into one. */
const together = (word: string): Meaning | undefined => {
  const [, base, digits] = TOGETHER.exec(word) ?? [];
  const plain = ABBREVIATION_MEANINGS.get(base ?? "");
  const works = Number(digits);
  if (plain?.kind !== "stitch" || plain.works !== 1 || plain.makes !== 1) return undefined;
  return works >= 2 && works <= MAX_COUNT ? { kind: "stitch", works, makes: 1 } : undefined;
};

export const makeLexicon = (aliases: ReadonlyMap<string, Meaning>): Lexicon => {
  const meanings = new Map([...ABBREVIATION_MEANINGS, ...aliases]);
  /** How many words the longest name starting with a given word has. */
  const longest = new Map<string, number>();
  for (const name of meanings.keys()) {
    const words = name.split(" ");
    longest.set(words[0], Math.max(words.length, longest.get(words[0]) ?? 0));
  }
  const meaningOf = (word: string) => meanings.get(word) ?? together(word);

  return {
    lookup: (text, at) => {
      RUN.lastIndex = at;
      const first = RUN.exec(text)?.[0];
      if (first === undefined) return undefined;
      // The words of the text, as written, with where each ends.
      const runs = [{ written: first, end: at + first.length }];
      const most = longest.get(normalize(first)) ?? 1;
      while (runs.length < most) {
        NEXT_RUN.lastIndex = runs.at(-1)!.end;
        const next = NEXT_RUN.exec(text);
        if (next === null) break;
        runs.push({ written: next[1], end: NEXT_RUN.lastIndex });
      }
      for (let length = runs.length; length >= 1; length--) {
        const last = runs[length - 1];
        const leading = runs.slice(0, length - 1).map((run) => run.written);
        const word = normalize([...leading, last.written].join(" "));
        const meaning = meaningOf(word);
        if (meaning !== undefined) return { meaning, word, end: last.end };
        // A name may be glued to its count: `ch3`.
        const digits = /\d+$/.exec(last.written)?.[0].length ?? 0;
        if (digits === 0 || digits === last.written.length) continue;
        const unglued = normalize([...leading, last.written.slice(0, -digits)].join(" "));
        const ungluedMeaning = meaningOf(unglued);
        if (ungluedMeaning !== undefined) {
          return { meaning: ungluedMeaning, word: unglued, end: last.end - digits };
        }
      }
      return undefined;
    },
  };
};

export const ABBREVIATIONS_ONLY = makeLexicon(new Map());

const NAME = /^\p{L}[\p{L}\d-]*(?: \p{L}[\p{L}\d-]*)*$/u;

/**
 * Whether an Alias may be called that: short, made of words starting with a letter, none of them
 * a word of the grammar, and not an Abbreviation, even followed by a count (`ch3`).
 */
export const isAliasName = (name: string): boolean => {
  if (name.length > MAX_NAME_LENGTH) return false;
  const spelled = name.normalize("NFC").trim().replace(/\s+/g, " ");
  if (!NAME.test(spelled)) return false;
  if (spelled.split(" ").some((word) => GRAMMAR_WORDS.has(normalize(word)))) return false;
  const abbreviation = ABBREVIATIONS_ONLY.lookup(spelled, 0);
  return abbreviation === undefined || !/^\d*$/.test(spelled.slice(abbreviation.end));
};
