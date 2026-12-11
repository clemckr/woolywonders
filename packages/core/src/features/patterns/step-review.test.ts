// Review findings on the Step grammar: one test per defect reproduced against the contract in
// step-grammar.ts. Expected values are reasoned from that contract, never taken from the engine.
import { assert, describe, expect, it } from "vitest";

import type { AliasSource, StepAnalysis } from "./step-grammar.ts";

import { analyzePattern } from "./step-grammar.ts";

/** A Step's text, or a Step with its Repeat. */
type Line = string | readonly [text: string, repeat: number];

interface Setup {
  readonly aliases?: ReadonlyArray<AliasSource>;
  readonly yarns?: ReadonlyArray<string>;
}

const analyze = (lines: ReadonlyArray<Line>, setup: Setup = {}) =>
  analyzePattern({
    lines: lines.map((line) =>
      typeof line === "string"
        ? { kind: "step" as const, text: line, repeat: 1 }
        : { kind: "step" as const, text: line[0], repeat: line[1] },
    ),
    aliases: setup.aliases ?? [],
    yarns: setup.yarns ?? [],
  });

const stepsOf = (lines: ReadonlyArray<Line>, setup?: Setup): ReadonlyArray<StepAnalysis> =>
  analyze(lines, setup).lines.filter((line): line is StepAnalysis => line.kind === "step");

const lastStep = (lines: ReadonlyArray<Line>, setup?: Setup): StepAnalysis => {
  const step = stepsOf(lines, setup).at(-1);
  assert(step !== undefined);
  return step;
};

/** A first Step leaving `count` stitches. */
const ring = (count: number): string => `${count} sc in MR`;

describe("a Step with no stitch other than plain chains (not yet implemented)", () => {
  // "A Step with no stitch other than plain chains (…, `ch 1, turn`), when it is not a
  // foundation chain, leaves what the previous one left."
  it("leaves what the previous Step left after `ch 1, turn`", () => {
    const step = lastStep([ring(20), "ch 1, turn"]);
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(20);
  });

  // Same rule: the chain is the Step's only item.
  it("leaves what the previous Step left after a lone `ch 1`", () => {
    const step = lastStep([ring(20), "ch 1"]);
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(20);
  });

  // Same rule, with `change to` beside the chain; the yarn in use still changes.
  it("leaves what the previous Step left after `ch 3, change to B, turn`", () => {
    const step = lastStep([ring(20), "ch 3, change to B, turn"], { yarns: ["A", "B"] });
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(20);
    expect(step.yarn).toBe("B");
  });

  // Same rule, and "A Repeat of N evaluates the Step N times, each against what the previous
  // time left."
  it("leaves what the previous Step left on every Repeat", () => {
    const step = lastStep([ring(20), ["ch 1, turn", 3]]);
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(20);
  });

  // The Step leaves 20, so the next one "works as many stitches as the previous one left".
  it("lets the next Step work what was left", () => {
    const [, turning, next] = stepsOf([ring(20), "ch 1, turn", "sc across"]);
    expect(turning.errors).toEqual([]);
    expect(next.errors).toEqual([]);
    expect(next.count).toBe(20);
  });

  // The next Step is checked against those 20: "an item needing more than is left is
  // `too-many-stitches`".
  it("checks the next Step against what was left", () => {
    const next = lastStep([ring(20), "ch 1, turn", "21 sc"]);
    expect(next.errors).toEqual([
      { code: "too-many-stitches", needs: 21, left: 20, start: 0, end: 5 },
    ]);
    expect(next.count).toBeNull();
  });

  // "when it is not a foundation chain": with nothing to work into, the chain is one and the
  // Step leaves N. (Guards the fix; passes today.)
  it("still reads a first `ch 5, turn` as a foundation chain", () => {
    const step = lastStep(["ch 5, turn"]);
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(5);
  });
});

describe("untrusted input", () => {
  // The grammar puts no limit on nesting groups, and the engine is "pure functions, shared by
  // the editor and the API": it reports errors, it does not throw.
  it("does not throw on deeply nested groups", () => {
    const depth = 5000;
    const text = `${"(".repeat(depth)}sc${")".repeat(depth)}`;
    expect(() => analyze([text])).not.toThrow();
  });

  // Same, for a group that is never closed (`unclosed-group`).
  it("does not throw on deeply nested unclosed groups", () => {
    expect(() => analyze(["[".repeat(5000)])).not.toThrow();
  });

  // Same, in an Alias's definition.
  it("does not throw on deeply nested groups in an Alias", () => {
    const depth = 5000;
    const definition = `${"(".repeat(depth)}sc${")".repeat(depth)}`;
    expect(() => analyze(["sc"], { aliases: [{ name: "deep", definition }] })).not.toThrow();
  });

  // "A name must start with a letter, be made of words of letters, digits and hyphens": such a
  // name is valid however many words it has, and a bad one is `invalid`, never an exception.
  it("does not throw on an Alias with a very long name", () => {
    const aliases = [{ name: "a ".repeat(5000), works: 1, makes: 1 }];
    expect(() => analyze(["sc"], { aliases })).not.toThrow();
  });

  // Same, for a single very long word.
  it("does not throw on an Alias named with one very long word", () => {
    const aliases = [{ name: "a".repeat(100_000), works: 1, makes: 1 }];
    expect(() => analyze(["sc"], { aliases })).not.toThrow();
  });

  // An Alias's works/makes are counts of stitches; a definition whose result does not fit a
  // number must not be reported as a sound Alias making Infinity stitches.
  it("does not report an Alias that makes Infinity stitches", () => {
    const definition = `(${"(".repeat(80)}10000 inc${") x 10000".repeat(80)}) in next st`;
    const [alias] = analyze([], { aliases: [{ name: "big", definition }] }).aliases;
    expect(alias.makes === null || Number.isSafeInteger(alias.makes)).toBe(true);
  });
});

describe("Alias names", () => {
  // A name may not "contain a word the grammar uses": `join dc` is `invalid`, so the Step reads
  // `join` as the keyword and what follows it as a Section title.
  it("refuses an Alias whose name starts with a keyword", () => {
    const aliases = [{ name: "join dc", works: 0, makes: 1 }];
    const analysis = analyze([ring(6), "sc around, join dc"], { aliases });
    expect(analysis.aliases[0].nameError).toBe("invalid");
    const step = lastStep([ring(6), "sc around, join dc"], { aliases });
    expect(step.errors).toEqual([{ code: "unknown-section", label: "dc", start: 16, end: 18 }]);
  });

  // "A name must start with a letter, be made of words of letters…": İ (U+0130) is a letter,
  // and names "match case-insensitively", so the Alias is valid and matches as it is written.
  it("accepts an Alias name whose lower case is longer than its upper case", () => {
    const aliases = [{ name: "İlmek", works: 1, makes: 1 }];
    const analysis = analyze(["2 İlmek"], { aliases });
    expect(analysis.aliases[0].nameError).toBeNull();
    const step = lastStep(["2 İlmek"], { aliases });
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(2);
  });

  // An `invalid` name names nothing: `sc, dc` is still two Abbreviations separated by a comma.
  it("does not let an invalid Alias name change how a Step is read", () => {
    const aliases = [{ name: "sc,", works: 1, makes: 1 }];
    const analysis = analyze([ring(2), "sc, dc"], { aliases });
    expect(analysis.aliases[0].nameError).toBe("invalid");
    const step = lastStep([ring(2), "sc, dc"], { aliases });
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(2);
  });
});

describe("counting", () => {
  // "`x N` is N times": 100 × 101 sc. `count` is null only "when the Step has errors or it is
  // unknown"; here nothing is wrong or unknown, yet the Step gets neither a count nor an error.
  it("counts nested `x N` groups past 10 000 passes", () => {
    const step = lastStep(["((sc) x 101) x 100"]);
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(10_100);
  });

  // "A Repeat of N evaluates the Step N times, each against what the previous time left":
  // 10 stitches growing by one a round for 200 rounds leave 210.
  it("counts a growing Step over a long Repeat", () => {
    const step = lastStep([ring(10), ["inc, (sc) around", 200]]);
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(210);
  });
});
