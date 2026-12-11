/**
 * Suggests the likely next Steps while a Pattern is written, from the amigurumi routine: a ring,
 * increases, straight rounds, then decreases mirroring the increases. Only the plainest Steps
 * are recognised; anything else gets no suggestion rather than a wrong one.
 */

import type { PatternSource } from "./step-grammar.ts";
import type { Lexicon } from "./step-lexicon.ts";
import type { ParsedStep, Stitch } from "./step-parser.ts";

import { analyzeAliases, analyzePattern } from "./step-grammar.ts";
import { normalize } from "./step-lexicon.ts";
import { parseStep, walk } from "./step-parser.ts";

export interface StepSuggestion {
  /** The Step text, valid under the grammar, in the Pattern's own notation. */
  readonly text: string;
  /** Stitch count the Step leaves. */
  readonly count: number;
  readonly kind: "increase" | "even" | "decrease" | "fasten-off";
  /** True when text equals the previous Step's: the UI raises that Step's Repeat instead of adding a line. */
  readonly repeatsPrevious: boolean;
}

type Shape =
  | { readonly kind: "ring"; readonly n: number }
  /** `rest` is the ` around` of `sc around` as written, empty for `30 sc`. */
  | { readonly kind: "even"; readonly rest: string }
  /** `(before sc, inc|dec, after sc) x n`. */
  | {
      readonly kind: "shaping";
      readonly dir: "inc" | "dec";
      readonly before: number;
      readonly after: number;
      readonly n: number;
    };

/** How the Pattern writes things, each taken from the nearest Step above that shows it. */
interface Notation {
  stitch?: string;
  inc?: string;
  dec?: string;
  count?: { readonly before: boolean; readonly gap: string };
  /** Whether a single stitch is written `1 sc` rather than `sc`. */
  one?: boolean;
  /** What follows a group's closing bracket, e.g. ` x 6`. */
  times?: string;
  open?: string;
  comma?: string;
  rest?: string;
}

const CLOSING: Readonly<Record<string, string>> = { "(": ")", "[": "]" };
const STITCH = /^(?:(\d+)(\s*))?(\D.*?)(?:(\s*)(\d+))?$/su;

const roleOf = (item: Stitch): "plain" | "inc" | "dec" | null => {
  if (item.chain) return null;
  const key = `${item.works}/${item.makes}`;
  return key === "1/1" ? "plain" : key === "1/2" ? "inc" : key === "2/1" ? "dec" : null;
};

/** A stitch that is only a name and a count: the AST drops BLO/FLO and `counts as`, so this reads the text. */
const written = (text: string, item: Stitch, lexicon: Lexicon) => {
  const end = item.placement?.start ?? item.end;
  const [, before, gapBefore, name, gapAfter, after] =
    STITCH.exec(text.slice(item.start, end).trimEnd()) ?? [];
  if (name === undefined || lexicon.lookup(name, 0)?.end !== name.length) return null;
  if (Number(before ?? after ?? 1) !== item.count) return null;
  const count =
    before === undefined && after === undefined
      ? null
      : { before: before !== undefined, gap: (before === undefined ? gapAfter : gapBefore) ?? "" };
  return { name, count };
};

const shapeOf = (text: string, step: ParsedStep, lexicon: Lexicon): Shape | null => {
  const [item] = step.items;
  if (step.errors.length > 0 || step.items.length !== 1) return null;
  if (item.kind === "stitch") {
    const stitch = written(text, item, lexicon);
    if (stitch === null || roleOf(item) !== "plain") return null;
    if (item.placement === null) return { kind: "even", rest: "" };
    if (item.placement.kind === "ring") return { kind: "ring", n: item.count };
    if (item.placement.kind !== "rest" || item.placement.leaving !== 0) return null;
    // The whitespace before the placement is copied along with it.
    const name = text.slice(item.start, item.placement.start).trimEnd();
    return { kind: "even", rest: text.slice(item.start + name.length, item.end) };
  }
  if (item.kind !== "group" || item.placement !== null) return null;
  let dir: "inc" | "dec" | null = null;
  let plain: string | null = null;
  const sides = [0, 0];
  for (const inner of item.items) {
    const stitch = inner.kind === "stitch" && inner.placement === null ? inner : null;
    const name = stitch && written(text, stitch, lexicon)?.name;
    const role = stitch && roleOf(stitch);
    if (!stitch || !name || !role) return null;
    if (role === "plain") {
      if ((plain ??= normalize(name)) !== normalize(name)) return null;
      sides[dir === null ? 0 : 1] += stitch.count;
    } else {
      if (dir !== null || stitch.count !== 1) return null;
      dir = role;
    }
  }
  return dir && { kind: "shaping", dir, before: sides[0], after: sides[1], n: item.times };
};

const notationOf = (
  steps: ReadonlyArray<{ text: string; step: ParsedStep; shape: Shape | null }>,
  lexicon: Lexicon,
): Notation => {
  const notation: Notation = {};
  for (const { text, step, shape } of steps.toReversed()) {
    if (step.errors.length > 0) continue;
    if (shape?.kind === "even") notation.rest ??= shape.rest;
    for (const item of walk(step.items)) {
      if (item.kind === "stitch") {
        const stitch = written(text, item, lexicon);
        const role = roleOf(item);
        if (stitch === null || role === null) continue;
        if (role !== "plain") notation[role] ??= stitch.name;
        else {
          notation.stitch ??= stitch.name;
          if (stitch.count !== null) notation.count ??= stitch.count;
          if (item.count === 1 && item.placement === null) notation.one ??= stitch.count !== null;
        }
      } else if (item.kind === "group" && item.placement === null) {
        const open = text.charAt(item.start);
        const close = text.indexOf(CLOSING[open], item.items.at(-1)?.end ?? item.start);
        const times = text.slice(close + 1, item.end);
        if (!/\d/.test(times)) continue;
        notation.times ??= times;
        notation.open ??= open;
        if (item.items.length > 1) {
          notation.comma ??= text.slice(item.items[0].end, item.items[1].start);
        }
      }
    }
  }
  return notation;
};

export const suggestNextSteps = (
  pattern: PatternSource,
  index: number,
): ReadonlyArray<StepSuggestion> => {
  const before = pattern.lines.slice(0, Math.max(0, index));
  const section = before.slice(before.findLastIndex((line) => line.kind === "section") + 1);
  const previous = section.at(-1);
  if (previous?.kind !== "step") return [];

  const { lexicon } = analyzeAliases(pattern.aliases);
  const context = { lexicon, yarns: pattern.yarns, sections: [], alias: false };
  const read = (text: string) => {
    const step = parseStep(text, context);
    return { text, step, shape: shapeOf(text, step, lexicon) };
  };
  // The count each Step of the Section leaves, null where it is not a sound, recognised shape.
  // Earlier Sections are analyzed too: the Section may join their pieces.
  const counted = analyzePattern({ ...pattern, lines: before })
    .lines.slice(before.length - section.length)
    .map((line) => (line.kind === "step" && line.errors.length === 0 ? line.count : null));
  const shapes = section.map((line, at) =>
    line.kind === "step" && counted[at] !== null ? read(line.text).shape : null,
  );
  const shape = shapes.at(-1);
  const m = counted.at(-1);
  if (shape == null || m == null) return [];

  const notation = notationOf(
    before.flatMap((line) => (line.kind === "step" ? [read(line.text)] : [])),
    lexicon,
  );
  const plain = (count: number): string => {
    const name = notation.stitch ?? "sc";
    if (count === 1 && notation.one === false) return name;
    const { before: first, gap } = notation.count ?? { before: true, gap: " " };
    return first ? `${count}${gap}${name}` : `${name}${gap}${count}`;
  };
  const shaping = (dir: "inc" | "dec", n: number, k: number, after = 0): string => {
    const open = notation.open ?? "(";
    const parts = [k - after && plain(k - after), notation[dir] ?? dir, after && plain(after)];
    const group = open + parts.filter(Boolean).join(notation.comma ?? ", ") + CLOSING[open];
    return group + (notation.times ?? " x 1").replace(/\d+/, String(n));
  };

  const shapings = shapes.filter((s) => s?.kind === "shaping");
  // N comes from the latest ring or shaping Step: the previous Step itself unless it is straight.
  const shaped = shapes.findLast((s) => s !== null && s.kind !== "even");
  const n = shaped?.n;
  // Without the N of the shaping so far there is no telling how to go on shaping.
  const k =
    shape.kind === "shaping"
      ? shape.before + shape.after
      : n !== undefined && m % n === 0
        ? m / n - 2
        : null;

  const increases = (inner: number): Array<string> => {
    if (n === undefined || inner < 0) return [];
    const plainly = shaping("inc", n, inner);
    if (inner < 2 || inner % 2 === 1) return [plainly];
    const staggered = shaping("inc", n, inner, inner / 2);
    // A Section that alternates the two goes on alternating.
    const [last, earlier] = shapings.filter((s) => s.dir === "inc").toReversed();
    const alternate = last?.after === 0 && earlier !== undefined && earlier.after > 0;
    return alternate ? [staggered, plainly] : [plainly, staggered];
  };
  /** The decrease back to `m - n`, arranged like the increase that came from there. */
  const decrease = (inner: number): Array<string> => {
    if (n === undefined || inner < 0) return [];
    const at = shapes.findLastIndex(
      (s, i) =>
        s?.kind === "shaping" && s.dir === "inc" && counted[i] === m && counted[i - 1] === m - n,
    );
    const mirrored = shapes[at];
    return [shaping("dec", n, inner, mirrored?.kind === "shaping" ? mirrored.after : 0)];
  };
  const even = notation.rest ? (notation.stitch ?? "sc") + notation.rest : plain(m);

  type Candidate = readonly [StepSuggestion["kind"], ReadonlyArray<string>];
  const candidates: ReadonlyArray<Candidate> =
    shape.kind === "ring"
      ? [
          ["increase", increases(0)],
          ["even", [even]],
        ]
      : shape.kind === "even"
        ? [
            ["even", [previous.text.trim()]],
            ["decrease", k === null ? [] : decrease(k)],
            ["increase", k === null ? [] : increases(k + 1)],
          ]
        : shape.dir === "inc"
          ? [
              ["increase", increases(k! + 1)],
              ["even", [even]],
              ["decrease", k === 0 ? [] : decrease(k!)],
            ]
          : k === 0
            ? [
                ["fasten-off", ["fasten off"]],
                ["decrease", shape.n % 2 === 0 ? [shaping("dec", shape.n / 2, 0)] : []],
              ]
            : [
                ["decrease", decrease(k! - 1)],
                ["even", [even]],
              ];

  const seen = new Set<string>();
  return candidates
    .flatMap(([kind, texts]) => texts.map((text) => ({ kind, text })))
    .filter(({ text }) => !seen.has(text) && seen.add(text))
    .flatMap(({ kind, text }): Array<StepSuggestion> => {
      // The engine has the last word on what the Step leaves, and on whether it holds at all.
      const lines = [...section, { kind: "step" as const, text, repeat: 1 }];
      const line = analyzePattern({ ...pattern, lines }).lines.at(-1)!;
      if (line.kind !== "step" || line.count === null || line.errors.length > 0) return [];
      const repeatsPrevious = normalize(text) === normalize(previous.text);
      return [{ text, count: line.count, kind, repeatsPrevious }];
    })
    .slice(0, 4);
};
