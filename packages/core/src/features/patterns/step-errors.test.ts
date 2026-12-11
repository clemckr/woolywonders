// Acceptance tests for the Step grammar, derived from the contract in step-grammar.ts.
// Every expected value is reasoned from that contract, never taken from the engine's output.
import { assert, describe, expect, it } from "vitest";

import type {
  AliasAnalysis,
  AliasSource,
  SectionSource,
  StepAnalysis,
  StepError,
} from "./step-grammar.ts";

import { analyzePattern } from "./step-grammar.ts";

/** A Step's text, a Step with its Repeat, or a Section. */
type Line = string | readonly [text: string, repeat: number] | SectionSource;

interface Setup {
  readonly aliases?: ReadonlyArray<AliasSource>;
  readonly yarns?: ReadonlyArray<string>;
}

const SECTION: SectionSource = { kind: "section", title: "Sleeve" };

const section = (title: string, count = 1): SectionSource => ({ kind: "section", title, count });

const analyze = (lines: ReadonlyArray<Line>, setup: Setup = {}) =>
  analyzePattern({
    lines: lines.map((line) =>
      typeof line === "string"
        ? { kind: "step" as const, text: line, repeat: 1 }
        : "kind" in line
          ? line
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

/** The Step alone: nothing came before it, so it is not checked against a pool. */
const only = (text: string, setup?: Setup): StepAnalysis => lastStep([text], setup);

/** A first Step leaving `count` stitches. */
const ring = (count: number): string => `${count} sc in MR`;

/** The Step worked into `pool` stitches. */
const after = (pool: number, text: string, setup?: Setup): StepAnalysis =>
  lastStep([ring(pool), text], setup);

const span = (text: string, part: string, occurrence = 0) => {
  let start = text.indexOf(part);
  for (let seen = 0; seen < occurrence && start !== -1; seen++) {
    start = text.indexOf(part, start + 1);
  }
  assert(start !== -1, `"${part}" is not in "${text}" ${occurrence + 1} time(s)`);
  return { start, end: start + part.length };
};

/** The error expected on `part` of `text`. */
const at = <E extends { readonly code: StepError["code"] }>(
  text: string,
  part: string,
  error: E,
  occurrence = 0,
) => ({ ...error, ...span(text, part, occurrence) });

const showLabel = (label: StepAnalysis["label"]): string | null =>
  label === null
    ? null
    : label.from === label.to
      ? `${label.kind} ${label.from}`
      : `${label.kind} ${label.from}-${label.to}`;

const labelsOf = (lines: ReadonlyArray<Line>, setup?: Setup) =>
  stepsOf(lines, setup).map((step) => showLabel(step.label));

const countsOf = (lines: ReadonlyArray<Line>, setup?: Setup) =>
  stepsOf(lines, setup).map((step) => step.count);

const yarnsOf = (lines: ReadonlyArray<Line>, setup?: Setup) =>
  stepsOf(lines, setup).map((step) => step.yarn);

const aliasesOf = (
  aliases: ReadonlyArray<AliasSource>,
  yarns: ReadonlyArray<string> = [],
): ReadonlyArray<AliasAnalysis> => analyzePattern({ lines: [], aliases, yarns }).aliases;

const aliasOf = (alias: AliasSource, yarns?: ReadonlyArray<string>): AliasAnalysis => {
  const analysis = aliasesOf([alias], yarns)[0];
  assert(analysis !== undefined);
  return analysis;
};

/** Each Step, worked into `pool` stitches, is valid and leaves `count`. */
const itLeaves = (
  cases: Array<[pool: number, text: string, count: number]>,
  setup?: Setup,
): void => {
  it.each(cases)("%i left: '%s' leaves %i", (pool, text, count) => {
    const step = after(pool, text, setup);
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(count);
  });
};

/** Each Step's only error is `code`, on `part`. */
const itRejects = (
  code: "placement-not-allowed" | "not-allowed-in-group",
  cases: Array<[text: string, part: string]>,
  setup?: Setup,
): void => {
  it.each(cases)("'%s' is rejected at '%s'", (text, part) => {
    const step = after(12, text, setup);
    expect(step.errors).toEqual([at(text, part, { code })]);
    expect(step.count).toBeNull();
  });
};

describe("output shape", () => {
  it("has one line per source line, in order", () => {
    const analysis = analyze([ring(6), SECTION, "sc 6", SECTION]);
    expect(analysis.lines.map((line) => line.kind)).toEqual(["step", "section", "step", "section"]);
    expect(analysis.lines[1]).toEqual({ kind: "section" });
  });

  it("analyses an empty Pattern", () => {
    expect(analyze([])).toEqual({ lines: [], aliases: [] });
  });

  it("has one entry per source Alias, in order, broken ones included", () => {
    const aliases = aliasesOf([
      { name: "shell", definition: "5 dc in next st" },
      { name: "2bad", definition: "sc" },
      { name: "bobble", works: 1, makes: 1 },
    ]);
    expect(aliases).toHaveLength(3);
    expect(aliases[0]).toEqual({ works: 1, makes: 5, nameError: null, errors: [] });
    expect(aliases[1]?.nameError).toBe("invalid");
    expect(aliases[2]).toEqual({ works: 1, makes: 1, nameError: null, errors: [] });
  });

  it.each([0, 1.5])("treats a Repeat of %d as 1", (repeat) => {
    const step = lastStep([ring(6), ["inc around", repeat]]);
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(12);
    expect(step.label).toEqual({ kind: "round", from: 2, to: 2 });
  });

  it("flags an empty Step", () => {
    const step = only("");
    expect(step.errors).toEqual([{ code: "empty-step", start: 0, end: 0 }]);
    expect(step.count).toBeNull();
  });

  it("flags a whitespace-only Step over its whole text", () => {
    expect(only("   ").errors).toEqual([{ code: "empty-step", start: 0, end: 3 }]);
  });

  it("gives a valid Step no errors, its count and its label", () => {
    expect(only("6 sc in MR")).toEqual({
      kind: "step",
      label: { kind: "round", from: 1, to: 1 },
      count: 6,
      yarn: null,
      errors: [],
    });
  });
});

describe("syntax errors", () => {
  it.each([
    ["foo", "foo"],
    ["sc, xyz, dc", "xyz"],
    ["2 foo", "foo"],
    ["foo3tog", "foo3tog"],
    ["shell", "shell"], // not an Alias of this Pattern
  ])("flags the unknown word in '%s'", (text, name) => {
    const step = only(text);
    expect(step.errors).toEqual([at(text, name, { code: "unknown-abbreviation", name })]);
    expect(step.count).toBeNull();
  });

  it.each(["yo", "sh", "rem", "pm", "RS"])("flags the term '%s' as not a stitch", (name) => {
    const text = `sc, ${name}, dc`;
    expect(only(text).errors).toEqual([at(text, name, { code: "not-a-stitch", name })]);
  });

  it.each<[string, string, number]>([
    ["sc in next foo", "in next foo", 0],
    ["sc in next st please", "please", 0],
    ["sc BLO FLO", "FLO", 0],
    ["sc x 6", "x 6", 0],
    ["sc, dc,", ",", 1], // trailing comma
    ["sc, , dc", ",", 1], // doubled comma
    [", sc", ",", 0], // leading comma
  ])("flags the text that does not parse in '%s'", (text, part, occurrence) => {
    const step = only(text);
    expect(step.errors).toEqual([at(text, part, { code: "unexpected-text" }, occurrence)]);
    expect(step.count).toBeNull();
  });

  it.each<[string, string, number]>([
    ["0 sc", "0", 0],
    ["sc 0", "0", 0],
    ["2 sc 2", "2", 1], // the second COUNT
    ["(sc, inc) x 0", "0", 0],
    ["(sc, inc) 0 times", "0", 0],
    ["sc in next 0 sts", "0", 0],
  ])("flags the count in '%s'", (text, part, occurrence) => {
    const step = only(text);
    expect(step.errors).toEqual([at(text, part, { code: "invalid-count" }, occurrence)]);
    expect(step.count).toBeNull();
  });

  it.each<[string, string]>([
    ["(sc, inc", "("],
    ["sc, [dc, hdc", "["],
    ["((sc, inc) x 2", "("],
  ])("flags the opening bracket of the unclosed group in '%s'", (text, bracket) => {
    expect(only(text).errors).toEqual([at(text, bracket, { code: "unclosed-group" })]);
  });

  it.each<[string, string]>([
    ["sc, inc)", ")"],
    ["sc]", "]"],
  ])("flags the unmatched closing bracket in '%s'", (text, bracket) => {
    expect(only(text).errors).toEqual([at(text, bracket, { code: "unmatched-close" })]);
  });

  it.each<[string, string]>([
    ["()", "()"],
    ["sc, ( ), dc", "( )"],
    ["[] x 2", "[]"],
  ])("flags the empty group in '%s' from bracket to bracket", (text, group) => {
    expect(only(text).errors).toEqual([at(text, group, { code: "empty-group" })]);
  });

  describe("counts as", () => {
    it.each<[string, string]>([
      ["sc, ch 3 (counts as dc)", "(counts as dc)"],
      ["sc 2, ch 1 (counts as st)", "(counts as st)"],
      ["(ch 3 (counts as dc), dc) x 2", "(counts as dc)"],
    ])("is misplaced in '%s'", (text, part) => {
      const step = only(text);
      expect(step.errors).toEqual([at(text, part, { code: "counts-as-misplaced" })]);
      expect(step.count).toBeNull();
    });

    it("may follow a turn, which is not a stitch", () => {
      const step = after(6, "turn, ch 3 (counts as dc), dc 5");
      expect(step.errors).toEqual([]);
      expect(step.count).toBe(6);
    });

    it("is an error after a stitch other than ch", () => {
      const step = only("sc (counts as st), sc");
      expect(step.errors.length).toBeGreaterThan(0);
      expect(step.count).toBeNull();
    });
  });

  describe("top-level items in a group", () => {
    itRejects(
      "not-allowed-in-group",
      ["turn", "join", "MR", "magic ring", "fasten off"].map((item): [string, string] => [
        `(sc, ${item}) x 2`,
        item,
      ]),
    );

    it("flags the item in a nested group", () => {
      const text = "[sc, (dc, turn)]";
      expect(only(text).errors).toEqual([at(text, "turn", { code: "not-allowed-in-group" })]);
    });
  });

  it("flags an unknown word inside nested groups", () => {
    const text = "(sc, (dc, foo) x 2) x 3";
    expect(only(text).errors).toEqual([
      at(text, "foo", { code: "unknown-abbreviation", name: "foo" }),
    ]);
  });

  it("reports several errors at once, sorted by start", () => {
    const text = "foo, (dc, turn) x 2, 0 hdc, yo";
    expect(only(text).errors).toEqual([
      at(text, "foo", { code: "unknown-abbreviation", name: "foo" }),
      at(text, "turn", { code: "not-allowed-in-group" }),
      at(text, "0", { code: "invalid-count" }),
      at(text, "yo", { code: "not-a-stitch", name: "yo" }),
    ]);
  });

  it("sorts an unknown yarn before a later unknown word", () => {
    const text = "change to Z, sc, foo";
    expect(only(text, { yarns: ["A"] }).errors).toEqual([
      at(text, "Z", { code: "unknown-yarn", label: "Z" }),
      at(text, "foo", { code: "unknown-abbreviation", name: "foo" }),
    ]);
  });

  it("sorts an unknown word before a later unknown yarn", () => {
    const text = "foo, sc, change to Z";
    expect(only(text, { yarns: ["A"] }).errors).toEqual([
      at(text, "foo", { code: "unknown-abbreviation", name: "foo" }),
      at(text, "Z", { code: "unknown-yarn", label: "Z" }),
    ]);
  });

  it("sorts a misplaced counts-as before a later unknown word", () => {
    const text = "sc, ch 2 (counts as st), foo";
    expect(only(text).errors).toEqual([
      at(text, "(counts as st)", { code: "counts-as-misplaced" }),
      at(text, "foo", { code: "unknown-abbreviation", name: "foo" }),
    ]);
  });
});

describe("positions", () => {
  it("counts leading whitespace", () => {
    const text = "   foo  ";
    expect(only(text).errors).toEqual([
      at(text, "foo", { code: "unknown-abbreviation", name: "foo" }),
    ]);
  });

  it("counts extra whitespace between items", () => {
    const text = "sc  ,   foo";
    expect(only(text).errors).toEqual([
      at(text, "foo", { code: "unknown-abbreviation", name: "foo" }),
    ]);
  });

  it("spans a placement from its first to its last token", () => {
    const text = "sc2tog  in   next   2  sts";
    expect(only(text).errors).toEqual([
      at(text, "in   next   2  sts", { code: "placement-not-allowed" }),
    ]);
  });

  it("spans an item from its first to its last token", () => {
    const text = " sc ,  2   dc  in next 3 sts ";
    // 2 left, sc takes 1, then 3 are needed.
    expect(after(2, text).errors).toEqual([
      at(text, "2   dc  in next 3 sts", { code: "too-many-stitches", needs: 3, left: 1 }),
    ]);
  });

  it("spans a group item up to its suffix", () => {
    const text = " [sc, inc]   around ";
    expect(only(text).errors).toEqual([
      at(text, "[sc, inc]   around", { code: "nothing-to-work-into" }),
    ]);
  });

  it("spans stitches-left over the trimmed text", () => {
    const text = "  sc 2  ";
    expect(after(6, text).errors).toEqual([at(text, "sc 2", { code: "stitches-left", left: 4 })]);
  });

  it("uses UTF-16 offsets after an astral character", () => {
    // The yarn emoji is one code point but two UTF-16 units, as String.indexOf counts.
    const text = "change to bleu pâle 🧶, foo";
    expect(only(text, { yarns: ["bleu pâle 🧶"] }).errors).toEqual([
      at(text, "foo", { code: "unknown-abbreviation", name: "foo" }),
    ]);
  });

  it("spans an astral yarn label in UTF-16 units", () => {
    const text = "sc 6, change to 🧶🧶";
    const [error] = only(text, { yarns: ["A"] }).errors;
    expect(error).toEqual(at(text, "🧶🧶", { code: "unknown-yarn", label: "🧶🧶" }));
    expect((error?.end ?? 0) - (error?.start ?? 0)).toBe(4);
  });

  it("counts × as one unit", () => {
    const text = "(sc) ×2, foo";
    expect(only(text).errors).toEqual([
      at(text, "foo", { code: "unknown-abbreviation", name: "foo" }),
    ]);
  });
});

describe("free whitespace and case", () => {
  it.each(["  6 sc in MR  ", "6   sc   in   MR", "6\tsc in MR", "6 SC in mr", "6 Sc In Mr"])(
    "reads '%s' as 6 sc in MR",
    (text) => {
      const step = only(text);
      expect(step.errors).toEqual([]);
      expect(step.count).toBe(6);
    },
  );

  it.each(["Magic Ring, 6 SC", "6 sc In Magic Ring", "6 sc IN RING"])(
    "reads the magic ring in '%s'",
    (text) => {
      const step = only(text);
      expect(step.errors).toEqual([]);
      expect(step.count).toBe(6);
      expect(showLabel(step.label)).toBe("round 1");
    },
  );

  itLeaves([
    [6, "SC 6", 6],
    [6, "Sl St 6", 6],
    [6, "sl  st 6", 6],
    [6, "sc blo around", 6],
    [6, "sc Flo AROUND", 6],
    [6, "Ch 3 (Counts As DC), dc 5", 6],
    [6, "sc 6, Fasten Off", 6],
    [6, "SK 2, sc 4", 4],
    [6, "SC2TOG Around", 3],
    [6, "Sc3Tog 2", 2],
    [6, "sc IN NEXT 6 STS", 6],
    [6, "TURN, sc Across", 6],
    [6, "sc 6, JOIN", 6],
    [6, "( sc ,  inc )   x   3", 9],
    [6, "(SC, INC) X 3", 9],
  ]);

  it("matches a yarn label whatever its case, and reports it as declared", () => {
    const step = only("6 sc in MR, Change To a", { yarns: ["B", "A"] });
    expect(step.errors).toEqual([]);
    expect(step.yarn).toBe("A");
  });
});

describe("counts and times", () => {
  itLeaves([
    [6, "6 sc", 6],
    [6, "sc 6", 6],
    // Each pass works 2 and makes 3.
    [6, "(sc, inc) x 3", 9],
    [6, "(sc, inc) x3", 9],
    [6, "(sc, inc)x3", 9],
    [6, "(sc, inc) ×3", 9],
    [6, "(sc, inc) × 3", 9],
    [6, "(sc, inc) 3 times", 9],
    [6, "[sc, inc] x 3", 9],
    [6, "[sc, inc] 3 times", 9],
    [2, "(sc, inc) x 1", 3],
  ]);
});

describe("placements", () => {
  describe("none: needs n·w, makes n·m", () => {
    itLeaves([
      [1, "sc", 1],
      [3, "3 sc", 3],
      [3, "sc 3", 3],
      [1, "inc", 2],
      [3, "3 inc", 6],
      [2, "sc2tog", 1],
      [6, "3 sc2tog", 3],
    ]);
  });

  describe("in next k sts: needs k, makes k·n·m", () => {
    itLeaves([
      [1, "sc in next st", 1],
      [1, "2 dc in next st", 2],
      [1, "inc in next st", 2],
      [1, "2 inc in next st", 4],
      [3, "sc in next 3 sts", 3],
      [3, "2 dc in next 3 sts", 6],
      [3, "inc in next 3 sts", 6],
      [3, "sc in each of next 3 sts", 3],
      [3, "2 dc in each of next 3 sts", 6],
      [3, "2 sc in first st, sc, 2 sc in last st", 5],
    ]);
  });

  describe("in same st or sp, in a chain space: needs 0, makes n·m", () => {
    itLeaves([
      [3, "sc 3, dc in same st", 4],
      [3, "sc 3, 2 dc in same st", 5],
      [3, "sc 3, 2 dc in same sp", 5],
      [3, "sc 3, inc in same st", 5],
      [2, "sc 2, 3 dc in ch-2 sp", 5],
      [2, "sc 2, 3 dc in next ch-2 sp", 5],
      [2, "3 dc in next sp, sc 2", 5],
      [2, "sc, inc in next ch-1 sp, sc", 4],
    ]);
  });

  describe("in MR or ring: needs 0, makes n·m, and the Step is not checked", () => {
    itLeaves([
      [4, "6 sc in MR", 6],
      [4, "6 sc in magic ring", 6],
      [4, "6 sc in ring", 6],
      [4, "3 inc in ring", 6],
      [4, "sc in MR", 1],
      [4, "2 sc, 6 sc in ring", 8],
      [4, "sc 9, 6 sc in ring", 15], // unchecked as a whole
    ]);

    it("is what the next Step is checked against", () => {
      expect(countsOf([ring(4), "6 sc in MR", "inc around"])).toEqual([4, 6, 12]);
    });
  });

  describe("in Nth ch from hook: needs N, makes n·m", () => {
    it.each<[string, string, number]>([
      ["ch 10", "sc in 2nd ch from hook, sc in each ch across", 9], // 1 + 8
      ["ch 10", "dc in 4th ch from hook, dc in each ch across", 7], // 1 + 6
      ["ch 3", "3 dc in 3rd ch from hook", 3],
      ["ch 5", "inc in 5th ch from hook", 2],
      ["ch 12", "sc in 10th ch from hook, sc 2", 3],
      // Not a foundation chain: the chains were just made, no stitch is used.
      ["6 sc in MR", "sc 3, ch 3, sl st in 3rd ch from hook, sc 3", 7],
      ["5 sc in MR", "2 sc in 2nd ch from hook, sc 5", 7],
      // The skipped chains make one stitch more.
      ["ch 10", "dc in 4th ch from hook (skipped chs count as dc), dc in each ch across", 8], // 2 + 6
      ["ch 10", "hdc in 3rd ch from hook (skipped chs count as hdc), hdc across", 9], // 2 + 7
      ["ch 10", "sc in 2nd ch from hook (skipped chs count as st), sc across", 10], // 2 + 8
      ["ch 4", "2 dc in 4th ch from hook (skipped chs count as dc)", 3],
      ["ch 10", "DC in 4th Ch From Hook (Skipped Chs Count As DC), dc across", 8],
    ])("after '%s', '%s' leaves %i", (first, text, count) => {
      const step = lastStep([first, text]);
      expect(step.errors).toEqual([]);
      expect(step.count).toBe(count);
    });

    it("counts the skipped chains of a foundation chain made in the same Step", () => {
      const step = only(
        "ch 10, dc in 4th ch from hook (skipped chs count as dc), dc in each ch across",
      );
      expect(step.errors).toEqual([]);
      expect(step.count).toBe(8); // 2 + 6
      expect(showLabel(step.label)).toBe("row 1");
    });

    it("spans the item up to its skipped chains", () => {
      const text = "ch 3, dc in 4th ch from hook (skipped chs count as dc)";
      expect(only(text).errors).toEqual([
        at(text, "dc in 4th ch from hook (skipped chs count as dc)", {
          code: "too-many-stitches",
          needs: 4,
          left: 3,
        }),
      ]);
    });

    it("flags a chain further than the chains made", () => {
      const text = "ch 3, sc in 5th ch from hook";
      expect(only(text).errors).toEqual([
        at(text, "sc in 5th ch from hook", { code: "too-many-stitches", needs: 5, left: 3 }),
      ]);
    });
  });

  describe("around and across: use up everything left", () => {
    itLeaves([
      [6, "sc around", 6],
      [6, "sc across", 6],
      [6, "sc in each st around", 6],
      [6, "sc in each st across", 6],
      [6, "sc in each ch across", 6],
      [6, "sc in each ch around", 6],
      [6, "2 sc in each st around", 12],
      [6, "inc around", 12],
      [6, "2 inc in each st across", 24],
      [6, "2 dc in each st to last 2 sts, sc 2", 10], // 4 x 2 + 2
      [6, "sc2tog around", 3],
      [6, "sc3tog across", 2],
      [6, "sc 2, sc2tog around", 4], // 2 + 4 / 2
    ]);

    it("flags a decrease that does not divide what is left", () => {
      const text = "sc2tog around";
      const step = after(7, text);
      expect(step.errors).toEqual([at(text, text, { code: "uneven-repeat", left: 7 })]);
      expect(step.count).toBeNull();
    });

    it("reports what was left when the uneven stitch began", () => {
      const text = "sc 2, sc2tog around";
      expect(after(7, text).errors).toEqual([
        at(text, "sc2tog around", { code: "uneven-repeat", left: 5 }),
      ]);
    });
  });

  describe("to last k sts: the same, leaving k", () => {
    itLeaves([
      [6, "sc to last st, 2 sc in last st", 7], // 5 + 2
      [6, "sc to last 2 sts, sc2tog", 5], // 4 + 1
      [6, "sc in each st to last 2 sts, sc2tog", 5],
      [6, "sc in each st to last st, inc", 7], // 5 + 2
      [6, "sc2tog to last 2 sts, sc 2", 4], // 4 / 2 + 2
      [4, "2 sc in each st to last st, sc", 7], // 3 x 2 + 1
      [6, "inc to last 3 sts, sc3tog", 7], // 3 x 2 + 1
      [2, "sc to last 2 sts, sc2tog", 1], // nothing to work before the last 2
    ]);

    it("flags a decrease that does not divide what is left before the last k", () => {
      const text = "sc2tog to last 2 sts, sc 2"; // 5 to work in pairs
      const step = after(7, text);
      expect(step.errors).toHaveLength(1);
      expect(step.errors[0]).toMatchObject(
        at(text, "sc2tog to last 2 sts", { code: "uneven-repeat" }),
      );
    });
  });

  describe("a placement the stitch cannot take", () => {
    itRejects("placement-not-allowed", [
      // in next k sts requires w = 1
      ["sc2tog in next st", "in next st"],
      ["sc2tog in next 2 sts", "in next 2 sts"],
      ["sc3tog in each of next 3 sts", "in each of next 3 sts"],
      ["ch in next st", "in next st"],
      ["ch 2 in next 2 sts", "in next 2 sts"],
      // in same st|sp, in a chain space, in MR|ring, in Nth ch from hook require w ≤ 1
      ["sc2tog in same st", "in same st"],
      ["sc3tog in same sp", "in same sp"],
      ["sc2tog in next ch-1 sp", "in next ch-1 sp"],
      ["sc2tog in ch-1 sp", "in ch-1 sp"],
      ["dc2tog in next sp", "in next sp"],
      ["sc2tog in MR", "in MR"],
      ["sc2tog in ring", "in ring"],
      ["sc2tog in magic ring", "in magic ring"],
      ["sc2tog in 2nd ch from hook", "in 2nd ch from hook"],
      // around, across and to last require w ≥ 1, and w = 1 when n > 1
      ["ch around", "around"],
      ["ch 2 across", "across"],
      ["ch in each st around", "in each st around"],
      ["ch to last st", "to last st"],
      // a COUNT with a bare around, across or to last
      ["2 sc around", "around"],
      ["sc 2 across", "across"],
      ["2 inc across", "across"],
      ["2 sc to last st", "to last st"],
      ["3 dc to last 2 sts", "to last 2 sts"],
      ["2 sc2tog around", "around"],
      ["sc2tog 2 in each st across", "in each st across"],
      ["2 sc2tog to last 2 sts", "to last 2 sts"],
      ["2 sc3tog in each st to last st", "in each st to last st"],
    ]);
  });
});

describe("skips", () => {
  itLeaves([
    [6, "sk, sc 5", 5],
    [6, "sk 2, sc 4", 4],
    [6, "sk next st, sc 5", 5],
    [6, "sk next 2 sts, sc 4", 4],
    [6, "sk next ch-1 sp, sc 6", 6], // a chain space is not a stitch
    [6, "sc 2, sk 2, sc 2", 4],
    [6, "(sc, sk) around", 3],
    [6, "(sc, sk next st) x 3", 3],
  ]);

  it("cannot skip more than is left", () => {
    const text = "sk 7";
    expect(after(6, text).errors).toEqual([
      at(text, text, { code: "too-many-stitches", needs: 7, left: 6 }),
    ]);
  });
});

describe("stitches worked together", () => {
  itLeaves([
    [2, "dc2tog", 1],
    [3, "sc3tog", 1],
    [3, "hdc3tog", 1],
    [3, "dc3tog", 1],
    [4, "tr4tog", 1],
    [5, "dc5tog", 1],
    [10, "sc10tog", 1],
    [6, "2 sc3tog", 2],
    [6, "sc3tog around", 2],
  ]);

  it("cannot be worked in one stitch", () => {
    const text = "sc3tog in next st";
    expect(only(text).errors).toEqual([at(text, "in next st", { code: "placement-not-allowed" })]);
  });
});

describe("BLO and FLO", () => {
  itLeaves([
    [6, "sc BLO around", 6],
    [6, "sc FLO in next 6 sts", 6],
    [1, "2 sc BLO in next st", 2],
    [6, "6 sc BLO", 6],
    [6, "sc 6 FLO", 6],
    [6, "(sc BLO, inc FLO) x 3", 9],
    [2, "sc2tog BLO", 1],
  ]);
});

describe("chains", () => {
  it("leaves a foundation chain's stitches, without a label", () => {
    expect(only("ch 21")).toEqual({
      kind: "step",
      label: null,
      count: 21,
      yarn: null,
      errors: [],
    });
  });

  it("starts a Section with a foundation chain", () => {
    const step = lastStep([ring(6), SECTION, "ch 8"]);
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(8);
    expect(step.label).toBeNull();
  });

  it("works the next Step into the foundation chain", () => {
    expect(countsOf(["ch 11", "sc in 2nd ch from hook, sc in each ch across"])).toEqual([11, 10]);
  });

  it("flags a Step working more than the foundation chain", () => {
    expect(lastStep(["ch 5", "sc 6"]).errors).toEqual([
      at("sc 6", "sc 6", { code: "too-many-stitches", needs: 6, left: 5 }),
    ]);
  });

  it("works a foundation chain in its own Step", () => {
    const step = only("ch 11, sc in 2nd ch from hook, sc in each ch across");
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(10); // 1 + 9
    expect(showLabel(step.label)).toBe("row 1");
  });

  it("makes a ring of chains worked into", () => {
    const step = only("ch 2, 6 sc in 2nd ch from hook");
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(6);
  });

  it("takes a leading ch for an ordinary chain when the Step works no chain from the hook", () => {
    const step = only("ch 11, sc 5"); // nothing came before: not checked
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(5);
  });

  it.each([[[]], [[ring(6), SECTION]]])(
    "cannot work across a chain made in the same Step (%#)",
    (before) => {
      const text = "ch 21, sc across";
      const step = lastStep([...before, text]);
      expect(step.errors).toEqual([at(text, "sc across", { code: "nothing-to-work-into" })]);
      expect(step.count).toBeNull();
    },
  );

  it("does not take a later ch for a foundation chain", () => {
    const step = only("sc 3, ch 5");
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(3);
  });

  it("does not take a ch in a group for a foundation chain", () => {
    const step = only("(ch 5), sc 5");
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(5);
  });

  it("takes a Section's opening ch 1 for a turning chain on work picked up from elsewhere", () => {
    const step = lastStep([ring(6), SECTION, "ch 1, sc 6"]);
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(6);
  });

  describe("when there are stitches to work into", () => {
    itLeaves([
      [6, "ch 1, sc 6", 6],
      [6, "sc 3, ch 2, sc 3", 6],
      [6, "ch 3, dc 6", 6],
      [6, "ch 1, turn, sc across", 6],
      [6, "sc 6, ch 1, turn", 6],
    ]);

    it("alone, leaves what the previous Step left", () => {
      const step = after(6, "ch 5");
      expect(step.errors).toEqual([]);
      expect(step.count).toBe(6);
    });

    it("is a foundation chain the first time only", () => {
      const step = lastStep([["ch 10", 2]]);
      expect(step.errors).toEqual([]);
      expect(step.count).toBe(10);
      expect(step.label).toBeNull();
    });
  });

  describe("a turning chain that counts: needs 1, makes 1", () => {
    itLeaves([
      [6, "ch 3 (counts as dc), dc 5", 6],
      [6, "ch 1 (counts as st), sc 5", 6],
      [6, "ch 2 (counts as hdc), turn, hdc across", 6],
      [6, "ch 3 (counts as dc), dc in same st, dc 5", 7],
      [6, "ch 3 (counts as dc), dc in each st to last st, 2 dc in last st", 7], // 1 + 4 + 2
    ]);

    describe("with a placement", () => {
      itLeaves([
        [6, "ch 3 (counts as dc) in same sp, dc 6", 7],
        [6, "ch 3 (counts as dc) in same st, dc 6", 7],
        [6, "ch 3 (counts as dc) in next ch-2 sp, dc 6", 7],
        [6, "turn, ch 2 (counts as hdc) in same st, hdc across", 7],
        [6, "ch 3 (counts as dc) in next st, dc 5", 6],
      ]);

      it("needs no stitch in a space", () => {
        const text = "ch 3 (counts as dc) in same sp, dc 7";
        expect(after(6, text).errors).toEqual([
          at(text, "dc 7", { code: "too-many-stitches", needs: 7, left: 6 }),
        ]);
      });

      it("counts in a ring", () => {
        const step = only("ch 3 (counts as dc) in ring, 11 dc in ring");
        expect(step.errors).toEqual([]);
        expect(step.count).toBe(12);
      });

      it("is still misplaced after another stitch", () => {
        const text = "sc, ch 3 (counts as dc) in same sp";
        expect(only(text).errors).toEqual([
          at(text, "(counts as dc)", { code: "counts-as-misplaced" }),
        ]);
      });
    });

    it("takes one of the stitches left", () => {
      const text = "ch 3 (counts as dc), dc 6";
      expect(after(6, text).errors).toEqual([
        at(text, "dc 6", { code: "too-many-stitches", needs: 6, left: 5 }),
      ]);
    });

    it("differs from a turning chain that does not count", () => {
      const text = "ch 3, dc 5";
      expect(after(6, text).errors).toEqual([at(text, text, { code: "stitches-left", left: 1 })]);
    });

    it("counts in a Step worked in a ring", () => {
      const step = only("ch 3 (counts as dc), 11 dc in ring, join");
      expect(step.errors).toEqual([]);
      expect(step.count).toBe(12);
    });
  });

  describe("magic ring", () => {
    it.each([
      "MR, 6 sc",
      "magic ring, 6 sc",
      "MR, 6 sc in MR",
      "MR, ch 1, 6 sc in ring",
      "ch 2, 6 sc in MR",
      "ch 4, 6 sc in ring",
    ])("'%s' leaves 6", (text) => {
      const step = only(text);
      expect(step.errors).toEqual([]);
      expect(step.count).toBe(6);
    });

    it("is not checked against what the previous Step left", () => {
      const step = after(4, "MR, 6 sc");
      expect(step.errors).toEqual([]);
      expect(step.count).toBe(6);
    });

    it("on its own Step is followed by an unchecked Step", () => {
      const steps = stepsOf(["MR", "6 sc", "inc around"]);
      expect(steps.map((step) => step.errors)).toEqual([[], [], []]);
      expect(steps.slice(1).map((step) => step.count)).toEqual([6, 12]);
      expect(steps.map((step) => showLabel(step.label))).toEqual([null, "round 1", "round 2"]);
    });
  });
});

describe("groups", () => {
  describe("repeating", () => {
    itLeaves([
      [2, "(sc, inc)", 3],
      [6, "(sc) x 6", 6],
      [6, "(sc, inc) around", 9],
      [6, "(sc, inc) across", 9],
      [8, "(sc, inc) to last 2 sts, sc 2", 11], // 3 x 3 + 2
      [7, "(sc, inc) to last st, sc", 10], // 3 x 3 + 1
      [6, "(sc in next 2 sts, 2 sc in next st) around", 8], // 2 x 4
      [6, "(sc 2, ch 1, sk) around", 4], // 2 x 2
      // Each pass works 2 x 2 + 2 = 6 and makes 2 x 3 + 1 = 7.
      [12, "((sc, inc) x 2, sc2tog) x 2", 14],
      [12, "((sc, inc) x 2, sc2tog) around", 14],
      [6, "[sc, (inc) x 2] around", 10], // each pass works 3, makes 5
      [7, "sc, [sc, sc2tog] around", 5], // 1 + 2 x 2
    ]);

    it.each<[number, string, string]>([
      [7, "(sc, inc) around", "(sc, inc) around"],
      [5, "(sc 2, inc) across", "(sc 2, inc) across"],
      [8, "(sc, inc) to last st, sc", "(sc, inc) to last st"], // 7 to work in pairs
      [8, "sc, [sc, sc2tog] around", "[sc, sc2tog] around"], // 7 to work in threes
    ])("with %i left, '%s' does not come out even", (pool, text, group) => {
      const step = after(pool, text);
      expect(step.errors).toHaveLength(1);
      expect(step.errors[0]).toMatchObject(at(text, group, { code: "uneven-repeat" }));
      expect(step.count).toBeNull();
    });

    it.each<[string, string]>([
      ["(ch 3) around", "(ch 3) around"],
      ["sc 2, (ch 1, 2 dc in same st) across", "(ch 1, 2 dc in same st) across"],
      ["(3 dc in next ch-1 sp, ch 1) to last st, sc", "(3 dc in next ch-1 sp, ch 1) to last st"],
    ])("flags '%s', whose pass works nothing", (text, group) => {
      const step = after(6, text);
      expect(step.errors).toEqual([at(text, group, { code: "repeat-works-nothing" })]);
      expect(step.count).toBeNull();
    });

    it("flags a group repeated more often than the stitches left allow", () => {
      const step = after(6, "(sc, inc) x 4"); // needs 8
      expect(step.errors.map((error) => error.code)).toEqual(["too-many-stitches"]);
      expect(step.count).toBeNull();
    });

    it("flags a group repeated too few times", () => {
      const text = "(sc, inc) x 3"; // works 6 of 7
      expect(after(7, text).errors).toEqual([at(text, text, { code: "stitches-left", left: 1 })]);
    });

    it("may hold a change of yarn", () => {
      const step = after(6, "(sc, change to B, sc) x 3", { yarns: ["A", "B"] });
      expect(step.errors).toEqual([]);
      expect(step.count).toBe(6);
      expect(step.yarn).toBe("B");
    });
  });

  describe("worked into each place", () => {
    itLeaves([
      [10, "(sc, dc) in each st around", 20],
      [10, "(sc, dc) in each st across", 20],
      [10, "(sc, dc) in each ch across", 20],
      [5, "(sc, dc) in each st around", 10], // an odd count is fine
      [3, "(sc, inc) in each st around", 9], // 3 in each
      [4, "(2 dc, ch 1) in each st around", 8],
      [4, "((dc, ch 1) x 2, dc) in each st around", 12],
      [6, "(sc, dc) in each st to last 2 sts, sc 2", 10], // 4 x 2 + 2
      [6, "(sc, dc) in each st to last st, sc", 11], // 5 x 2 + 1
      // Without "in each", the stitches of the group alternate over what is left.
      [10, "(sc, dc) around", 10],
      [10, "(sc, dc) across", 10],
      [6, "(sc, dc) to last 2 sts, sc 2", 6],
      [6, "(sc, sc2tog) around", 4], // a decrease is fine when alternating
    ]);

    it("differs from alternating over an odd count", () => {
      const text = "(sc, dc) around";
      const step = after(5, text);
      expect(step.errors).toHaveLength(1);
      expect(step.errors[0]).toMatchObject(at(text, text, { code: "uneven-repeat" }));
    });

    it("needs each of its places", () => {
      const text = "(sc, dc) in each of next 3 sts";
      expect(after(2, text).errors).toEqual([
        at(text, text, { code: "too-many-stitches", needs: 3, left: 2 }),
      ]);
    });

    itRejects("placement-not-allowed", [
      ["(sc in next st, dc) in each st around", "in next st"],
      ["(sc, sc2tog) in each st around", "sc2tog"],
      ["(sc, dc3tog) in each st to last st", "dc3tog"],
      ["((sc, dc) around) in each st across", "around"],
      ["((sc, dc) in same st, hdc) in each of next 2 sts", "in same st"],
    ]);
  });

  describe("worked into one place", () => {
    itLeaves([
      [1, "(2 dc, ch 1, 2 dc) in next st", 4],
      [1, "(2 dc, ch 1, 2 dc) in first st", 4],
      [3, "sc 3, (sc, hdc, dc) in same st", 6],
      [2, "sc 2, (3 dc, ch 2, 3 dc) in next ch-2 sp", 8],
      [2, "sc 2, (3 dc, ch 2, 3 dc) in ch-2 sp", 8],
      [1, "((dc, ch 1) x 3, dc) in next st", 4],
      [1, "((dc) x 2, (hdc)) in last st", 3],
      [1, "(dc, inc) in next st", 3], // inc makes 2
      [2, "(sc, dc) in next 2 sts", 4], // both stitches in each of the 2
      [3, "(sc, dc) in each of next 3 sts", 6],
      [4, "[(dc, ch 1) x 2, dc] in ring", 3], // not checked
    ]);

    it("goes into a chain counted from the hook", () => {
      const step = lastStep(["ch 3", "(2 dc, ch 1, 2 dc) in 3rd ch from hook"]);
      expect(step.errors).toEqual([]);
      expect(step.count).toBe(4);
    });

    it("needs its one place", () => {
      const text = "sc 2, (2 dc, ch 1, 2 dc) in next st";
      expect(after(2, text).errors).toEqual([
        at(text, "(2 dc, ch 1, 2 dc) in next st", {
          code: "too-many-stitches",
          needs: 1,
          left: 0,
        }),
      ]);
    });

    it("flags a stitch of the group that has its own placement", () => {
      const text = "(sc in same st, dc) in next st";
      expect(only(text).errors).toEqual([
        at(text, "in same st", { code: "placement-not-allowed" }),
      ]);
    });

    it("flags a stitch of the group that works 2 or more", () => {
      const text = "(sc, sc2tog) in next st";
      expect(only(text).errors).toEqual([at(text, "sc2tog", { code: "placement-not-allowed" })]);
    });

    it("flags a nested group that repeats over what is left", () => {
      const text = "((sc, dc) around) in next st";
      expect(after(12, text).errors).toEqual([
        at(text, "around", { code: "placement-not-allowed" }),
      ]);
    });

    it("flags a nested group that has its own place", () => {
      const text = "((sc, dc) in same st, hdc) in next st";
      expect(only(text).errors).toEqual([
        at(text, "in same st", { code: "placement-not-allowed" }),
      ]);
    });
  });
});

describe("the pool, from Step to Step", () => {
  it("accepts a Step working exactly what the previous one left", () => {
    expect(countsOf([ring(6), "inc around", "sc 12"])).toEqual([6, 12, 12]);
    expect(stepsOf([ring(6), "inc around", "sc 12"]).map((step) => step.errors)).toEqual([
      [],
      [],
      [],
    ]);
  });

  it("flags a Step working more than the previous one left", () => {
    const text = "sc 7";
    const step = after(6, text);
    expect(step.errors).toEqual([at(text, text, { code: "too-many-stitches", needs: 7, left: 6 })]);
    expect(step.count).toBeNull();
  });

  it("flags the item that runs out, with what was left by then", () => {
    const text = "sc 4, 2 dc in next 3 sts";
    expect(after(6, text).errors).toEqual([
      at(text, "2 dc in next 3 sts", { code: "too-many-stitches", needs: 3, left: 2 }),
    ]);
  });

  it("flags a Step working less than the previous one left", () => {
    const text = "sc 5";
    const step = after(6, text);
    expect(step.errors).toEqual([at(text, text, { code: "stitches-left", left: 1 })]);
    expect(step.count).toBeNull();
  });

  it("does not check a first Step", () => {
    const step = only("sc 5, sc2tog");
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(6);
  });

  describe("after a Step with errors", () => {
    const lines = [ring(6), "sc 5", "inc around", "sc 100", ring(6), "sc 7"];

    it("leaves the following Steps unchecked and uncounted", () => {
      const [, broken, ...rest] = stepsOf(lines);
      expect(broken?.errors).toHaveLength(1);
      expect(rest.slice(0, 2)).toMatchObject([
        { errors: [], count: null },
        { errors: [], count: null },
      ]);
    });

    it("checks again from a Step that starts afresh", () => {
      const [fresh, next] = stepsOf(lines).slice(4);
      expect(fresh).toMatchObject({ errors: [], count: 6 });
      expect(next?.errors).toEqual([
        at("sc 7", "sc 7", { code: "too-many-stitches", needs: 7, left: 6 }),
      ]);
    });

    it("is the same after a syntax error", () => {
      expect(lastStep([ring(6), "foo", "sc around"])).toMatchObject({ errors: [], count: null });
    });

    it("still reports the following Steps' own errors", () => {
      expect(lastStep([ring(6), "sc 5", "foo"]).errors).toEqual([
        at("foo", "foo", { code: "unknown-abbreviation", name: "foo" }),
      ]);
    });

    it("checks again from the next Section", () => {
      const [, , first, second] = stepsOf([ring(6), "sc 5", SECTION, "sc 10", "sc 9"]);
      expect(first).toMatchObject({ errors: [], count: 10 });
      expect(second?.errors).toEqual([at("sc 9", "sc 9", { code: "stitches-left", left: 1 })]);
    });
  });

  describe("at the start of a Section", () => {
    it("does not check against the previous Section", () => {
      const step = lastStep([ring(6), SECTION, "sc 10"]);
      expect(step.errors).toEqual([]);
      expect(step.count).toBe(10);
    });

    it("has nothing to work around", () => {
      expect(lastStep([ring(6), SECTION, "sc around"]).errors).toEqual([
        at("sc around", "sc around", { code: "nothing-to-work-into" }),
      ]);
    });
  });

  describe("when nothing came before", () => {
    it.each([
      "sc around",
      "sc across",
      "sc in each st around",
      "sc in each ch across",
      "sc to last st",
      "sc in each st to last 2 sts",
      "(sc, inc) around",
      "[sc, inc] to last st",
      "(sc, dc) in each st around",
    ])("'%s' has nothing to work into", (text) => {
      const step = only(text);
      expect(step.errors).toEqual([at(text, text, { code: "nothing-to-work-into" })]);
      expect(step.count).toBeNull();
    });

    it("flags only the item that uses up what is left", () => {
      const text = "sc 2, inc around";
      expect(only(text).errors).toEqual([at(text, "inc around", { code: "nothing-to-work-into" })]);
    });
  });

  describe("Repeats", () => {
    it.each<[string, string, number, number]>([
      [ring(6), "sc around", 5, 6],
      [ring(8), "(sc, inc) around", 3, 27], // 8 → 12 → 18 → 27
      [ring(2), "inc around", 3, 16], // 2 → 4 → 8 → 16
      [ring(12), "sc2tog around", 2, 3], // 12 → 6 → 3
      [ring(11), "sc2tog, sc to last 2 sts, sc2tog", 4, 3], // 11 → 9 → 7 → 5 → 3
    ])("after '%s', '%s' x %i leaves %i", (first, text, repeat, count) => {
      const step = lastStep([first, [text, repeat]]);
      expect(step.errors).toEqual([]);
      expect(step.count).toBe(count);
    });

    it("checks the second time against what the first left", () => {
      // The first time is not checked and leaves 5; the second works 4 of them.
      const text = "sc 3, inc";
      expect(lastStep([[text, 2]]).errors).toEqual([
        at(text, text, { code: "stitches-left", left: 1 }),
      ]);
    });

    it("keeps a first Step that leaves what it works", () => {
      const step = lastStep([["sc 6", 3]]);
      expect(step.errors).toEqual([]);
      expect(step.count).toBe(6);
    });

    it("checks the next Step against the last time", () => {
      expect(countsOf([ring(8), ["(sc, inc) around", 2], "sc 18"])).toEqual([8, 18, 18]);
    });

    it("reports once a stitch that stops dividing on a later time", () => {
      const text = "sc2tog around"; // 12 → 6 → 3, and 3 is odd
      const step = lastStep([ring(12), [text, 3]]);
      expect(step.errors).toEqual([at(text, text, { code: "uneven-repeat", left: 3 })]);
      expect(step.count).toBeNull();
    });

    it("reports once a group that stops dividing on a later time", () => {
      const text = "(sc, inc) around"; // 4 → 6 → 9, and 9 is odd
      const step = lastStep([ring(4), [text, 3]]);
      expect(step.errors).toHaveLength(1);
      expect(step.errors[0]).toMatchObject(at(text, text, { code: "uneven-repeat" }));
      expect(step.count).toBeNull();
    });

    it("reports once an error made every time", () => {
      expect(lastStep([ring(6), ["sc 5", 3]]).errors).toEqual([
        at("sc 5", "sc 5", { code: "stitches-left", left: 1 }),
      ]);
      expect(lastStep([["sc, foo", 3]]).errors).toHaveLength(1);
    });
  });
});

describe("fasten off", () => {
  itLeaves([
    [24, "sl st, fasten off", 24], // 1 made, 23 unworked
    [12, "sc in next 6 sts, fasten off", 12], // 6 made, 6 unworked
    [6, "inc 2, fasten off", 8], // 4 made, 4 unworked
    [6, "sc2tog around, fasten off", 3],
    [6, "sc 6, fasten off", 6],
    [6, "fasten off", 6],
  ]);

  it("still cannot work more than is left", () => {
    const text = "sc 7, fasten off";
    expect(after(6, text).errors).toEqual([
      at(text, "sc 7", { code: "too-many-stitches", needs: 7, left: 6 }),
    ]);
  });

  it("leaves nothing to check the next Step against", () => {
    const steps = stepsOf([ring(6), "sc 3, fasten off", "sc 10", "sc 10"]);
    expect(steps.map((step) => step.errors)).toEqual([[], [], [], []]);
    expect(steps.map((step) => step.count)).toEqual([6, 6, 10, 10]);
  });

  it("leaves nothing to work around", () => {
    const text = "sc around";
    expect(lastStep([ring(6), "sc 6, fasten off", text]).errors).toEqual([
      at(text, text, { code: "nothing-to-work-into" }),
    ]);
  });

  it("lets a foundation chain start, in the same Section and numbering", () => {
    const lines = [
      ring(6),
      "sc 6, fasten off",
      "ch 8",
      "sc in 2nd ch from hook, sc in each ch across",
    ];
    expect(countsOf(lines)).toEqual([6, 6, 8, 7]);
    expect(labelsOf(lines)).toEqual(["round 1", "round 2", null, "row 3"]);
  });

  it("lets work picked up from elsewhere start with a turning chain", () => {
    const step = lastStep([ring(6), "sc 6, fasten off", "ch 1, sc 4, turn"]);
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(4);
  });

  it("keeps the kind and numbering of the Section", () => {
    expect(labelsOf([ring(6), "sc 6, fasten off", "sc 6"])).toEqual([
      "round 1",
      "round 2",
      "round 3",
    ]);
  });
});

describe("joining pieces", () => {
  const aliases = [{ name: "bridge", works: 0, makes: 1 }];
  /** Two legs of 8: the Section is worked twice. */
  const legs: ReadonlyArray<Line> = [
    section("Legs", 2),
    "MR, 8 sc in MR",
    ["8 sc", 2],
    "sl st, fasten off",
  ];
  const round = "6 sc, bridge, 8 sc, sc in next sp, 2 sc"; // works 16, makes 18

  it("works a Section's piece, times its count, into the joining Step", () => {
    const lines = [...legs, section("Body"), `join Legs, ${round}`, "18 sc"];
    const steps = stepsOf(lines, { aliases });
    expect(steps.map((step) => step.errors)).toEqual([[], [], [], [], []]);
    expect(steps.map((step) => step.count)).toEqual([8, 8, 8, 18, 18]);
    expect(labelsOf(lines, { aliases }).slice(3)).toEqual(["round 1", "round 2"]);
  });

  it("joins several Sections, fastened off or not, one item each", () => {
    const lines = [
      section("Right leg"),
      "MR, 8 sc in MR",
      "8 sc, fasten off",
      section("Left leg"),
      "MR, 8 sc in MR",
      "8 sc",
      section("Body"),
      `join Right leg, join Left leg, ${round}`,
    ];
    const step = lastStep(lines, { aliases });
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(18);
  });

  it("matches the title as Pattern Yarn labels match", () => {
    const step = lastStep([...legs, section("Body"), "join   LEGS , 16 sc"]);
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(16);
  });

  it("adds the piece to what the previous Step left", () => {
    expect(lastStep([...legs, section("Body"), ring(6), "join Legs, sc 22"]).count).toBe(22);
  });

  it("joins on the first Repeat only", () => {
    expect(lastStep([...legs, section("Body"), ring(6), ["join Legs, sc around", 2]]).count).toBe(
      22,
    );
  });

  it("leaves the joined stitches after a Step that only joins", () => {
    const lines = [...legs, section("Body"), "join Legs", "16 sc"];
    expect(countsOf(lines).slice(3)).toEqual([16, 16]);
    expect(labelsOf(lines).slice(3)).toEqual([null, "round 1"]);
  });

  it("checks the joining Step against the joined stitches", () => {
    const text = "join Legs, 17 sc";
    expect(lastStep([...legs, section("Body"), text]).errors).toEqual([
      at(text, "17 sc", { code: "too-many-stitches", needs: 17, left: 16 }),
    ]);
  });

  it("leaves the Step uncounted when the piece is unknown", () => {
    const step = lastStep([section("Legs"), ring(6), "sc 7", section("Body"), "join Legs, 6 sc"]);
    expect(step.errors).toEqual([]);
    expect(step.count).toBeNull();
  });

  it("refuses a Section that does not end before the Step", () => {
    const text = "join Legs, 6 sc";
    for (const before of [
      [section("Legs"), ring(6)],
      [ring(6), section("Body")],
    ]) {
      expect(lastStep([...before, text]).errors).toEqual([
        at(text, "Legs", { code: "unknown-section", label: "Legs" }),
      ]);
    }
    const unknown = "join Arms, 6 sc";
    expect(lastStep([...legs, section("Body"), unknown]).errors).toEqual([
      at(unknown, "Arms", { code: "unknown-section", label: "Arms" }),
    ]);
  });

  it("joins a Section once", () => {
    const text = "join legs, 16 sc";
    const steps = stepsOf([...legs, section("Body"), "join Legs, 16 sc", text]);
    expect(steps.at(-2)!.errors).toEqual([]);
    expect(steps.at(-1)!.errors).toEqual([
      at(text, "legs", { code: "section-already-joined", label: "legs" }),
    ]);
  });

  it("does not join inside a group", () => {
    const text = "(join Legs), 16 sc";
    expect(lastStep([...legs, section("Body"), text]).errors).toEqual([
      at(text, "join Legs", { code: "not-allowed-in-group" }),
    ]);
  });

  it("leaves a Section to join after a join that does not parse", () => {
    const lines = [...legs, section("Body"), "(join Legs), 16 sc", "join Legs, 16 sc"];
    // The Step after one with errors is not counted, but the Section is still free to join.
    expect(lastStep(lines).errors).toEqual([]);
    const misspelt = [...legs, section("Body"), "join Legs, 16 scx", "join Legs, 16 sc"];
    expect(lastStep(misspelt).errors).toEqual([]);
  });

  it("joins the latest Section of a title, even when an earlier one was joined", () => {
    const leg = [section("Leg"), "MR, 6 sc in MR", "sl st, fasten off"];
    const lines = [...leg, section("Body"), "join Leg, 6 sc", ...leg, section("Tail")];
    expect(lastStep([...lines, "join Leg, 6 sc"])).toMatchObject({ count: 6, errors: [] });
  });
});

describe("a Step with no stitch", () => {
  const yarns = ["A", "B"];

  it.each(["turn", "join", "change to B", "fasten off", "ch 1, turn", "turn, ch 3", "ch 1"])(
    "'%s' leaves what the previous Step left",
    (text) => {
      const step = after(6, text, { yarns });
      expect(step.errors).toEqual([]);
      expect(step.count).toBe(6);
    },
  );

  it("passes the stitches on to the next Step", () => {
    expect(lastStep([ring(6), "turn", "sc 7"]).errors).toEqual([
      at("sc 7", "sc 7", { code: "too-many-stitches", needs: 7, left: 6 }),
    ]);
    expect(countsOf([ring(6), "change to B", "inc around"], { yarns })).toEqual([6, 6, 12]);
    expect(lastStep([ring(6), "ch 1, turn", "sc 5"]).errors).toEqual([
      at("sc 5", "sc 5", { code: "stitches-left", left: 1 }),
    ]);
  });

  it("has no label and takes no number", () => {
    expect(
      labelsOf([ring(6), "turn", "change to B", "join", ["ch 1, turn", 2], "fasten off", "sc 6"], {
        yarns,
      }),
    ).toEqual(["round 1", null, null, null, null, null, "row 2"]);
  });

  it.each<[string, string]>([
    ["ch 1, turn", "row 2"],
    ["turn", "row 2"],
    ["change to B", "round 2"], // says nothing: the kind of the last labelled Step
  ])("'%s' tells the next Step its kind", (text, label) => {
    expect(labelsOf([ring(6), text, "sc 6"], { yarns })).toEqual(["round 1", null, label]);
  });

  it("tells the next Step it is a round", () => {
    expect(labelsOf(["sc 6, turn", "join", "sc 6"])).toEqual(["row 1", null, "round 2"]);
    expect(labelsOf(["MR", "6 sc"])).toEqual([null, "round 1"]);
  });

  it("changes the yarn", () => {
    expect(yarnsOf([ring(6), "change to B", "sc 6"], { yarns })).toEqual(["A", "B", "B"]);
  });
});

describe("labels", () => {
  it.each([
    "sc around",
    "sc in each st around",
    "sc in each ch around",
    "(sc, inc) around",
    "sc 6, join",
    "6 sc in MR",
    "6 sc in ring",
    "6 sc in magic ring",
    "MR, 6 sc",
    "magic ring, 6 sc",
    "(sc, dc) in each st around",
  ])("'%s' is a round, even after a row", (text) => {
    expect(labelsOf(["sc 6, turn", text])).toEqual(["row 1", "round 2"]);
  });

  it.each([
    "sc 6, turn",
    "turn, sc 6",
    "sc across",
    "sc in each st across",
    "sc in each ch across",
    "(sc, inc) across",
  ])("'%s' is a row, even after a round", (text) => {
    expect(labelsOf([ring(6), text])).toEqual(["round 1", "row 2"]);
  });

  it.each(["ch 1, turn, sc around", "turn, sc 6, join", "sc across, join", "turn, 6 sc in MR"])(
    "round wording beats row wording in '%s'",
    (text) => {
      expect(labelsOf(["sc 6, turn", text])).toEqual(["row 1", "round 2"]);
    },
  );

  it("takes the kind of the previous labelled Step", () => {
    expect(labelsOf([ring(6), "(sc, inc) x 3", "sc 9"])).toEqual(["round 1", "round 2", "round 3"]);
    expect(labelsOf(["sc 6, turn", "sc 6"])).toEqual(["row 1", "row 2"]);
  });

  it("gives 'to last' no kind of its own", () => {
    expect(labelsOf([ring(6), "sc to last st, sc"])).toEqual(["round 1", "round 2"]);
    expect(labelsOf(["sc 6, turn", "sc to last st, sc"])).toEqual(["row 1", "row 2"]);
  });

  it("numbers rounds and rows of a Section in one sequence", () => {
    expect(labelsOf([ring(6), "sc 6, turn", "sc 6"])).toEqual(["round 1", "row 2", "row 3"]);
  });

  it("looks ahead when no labelled Step came before", () => {
    expect(labelsOf(["sc 6", "sc 6, turn"])).toEqual(["row 1", "row 2"]);
    expect(labelsOf(["sc 6", "sc 6", "sc around"])).toEqual(["round 1", "round 2", "round 3"]);
  });

  it("prefers the previous Step's kind to the next one's", () => {
    expect(labelsOf([ring(6), "sc 6", "sc 6, turn"])).toEqual(["round 1", "round 2", "row 3"]);
  });

  it("leaves Steps unlabelled when nothing in the Section says round or row", () => {
    expect(labelsOf(["sc 6", "sc 6"])).toEqual([null, null]);
  });

  it("gives a Step that is only a foundation chain no label and no number", () => {
    expect(labelsOf(["ch 7", "sc in 2nd ch from hook, sc 5", "ch 1, turn, sc across"])).toEqual([
      null,
      "row 1",
      "row 2",
    ]);
  });

  it("labels a foundation chain worked in its own Step", () => {
    expect(labelsOf(["ch 7, sc in 2nd ch from hook, sc in each ch across"])).toEqual(["row 1"]);
  });

  it("restarts the numbering in each Section", () => {
    expect(labelsOf([ring(6), "inc around", SECTION, ring(6), ["sc around", 3]])).toEqual([
      "round 1",
      "round 2",
      "round 1",
      "round 2-4",
    ]);
  });

  it("does not take a kind from another Section", () => {
    expect(labelsOf([ring(6), SECTION, "sc 6", "sc 6, turn"])).toEqual([
      "round 1",
      "row 1",
      "row 2",
    ]);
    expect(labelsOf(["sc 6", SECTION, "sc 6, turn"])).toEqual([null, "row 1"]);
  });

  it("skips a Section's foundation chain when numbering", () => {
    expect(
      labelsOf([ring(6), SECTION, "ch 7", "sc in 2nd ch from hook, sc in each ch across"]),
    ).toEqual(["round 1", null, "row 1"]);
  });

  it("gives a Repeat of N the next N numbers", () => {
    expect(stepsOf([ring(6), ["sc around", 6], "sc around"]).map((step) => step.label)).toEqual([
      { kind: "round", from: 1, to: 1 },
      { kind: "round", from: 2, to: 7 },
      { kind: "round", from: 8, to: 8 },
    ]);
    expect(labelsOf([["6 sc in MR", 3]])).toEqual(["round 1-3"]);
  });

  it("labels a Step whose stitches do not add up", () => {
    expect(labelsOf([ring(6), "sc 5, turn", "sc across"])).toEqual(["round 1", "row 2", "row 3"]);
  });
});

describe("Pattern Yarns", () => {
  const yarns = ["A", "B"];

  it("starts with the first yarn", () => {
    expect(yarnsOf(["6 sc in MR"], { yarns })).toEqual(["A"]);
  });

  it("is null when the Pattern declares none", () => {
    expect(yarnsOf(["6 sc in MR", "sc around"])).toEqual([null, null]);
  });

  it("keeps a change for the following Steps", () => {
    expect(yarnsOf(["6 sc in MR", "sc 6, change to B", "sc 6"], { yarns })).toEqual([
      "A",
      "B",
      "B",
    ]);
  });

  it("is the yarn in use when the Step ends", () => {
    const step = only("change to B, sc 3, change to A, sc 3", { yarns });
    expect(step.errors).toEqual([]);
    expect(step.yarn).toBe("A");
  });

  it("carries across Sections", () => {
    expect(yarnsOf(["6 sc in MR, change to B", SECTION, "6 sc in MR"], { yarns })).toEqual([
      "B",
      "B",
    ]);
  });

  it("does not count as a stitch", () => {
    const step = after(6, "sc 3, change to B, sc 3", { yarns });
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(6);
  });

  it("flags the label of an unknown yarn and keeps the yarn in use", () => {
    const text = "sc 6, change to Z";
    const step = only(text, { yarns });
    expect(step.errors).toEqual([at(text, "Z", { code: "unknown-yarn", label: "Z" })]);
    expect(step.yarn).toBe("A");
  });

  it("flags a multi-word unknown label as a whole", () => {
    const text = "change to dark red, sc 6";
    expect(only(text, { yarns }).errors).toEqual([
      at(text, "dark red", { code: "unknown-yarn", label: "dark red" }),
    ]);
  });

  it("flags any change when no yarn is declared", () => {
    const text = "sc 6, change to A";
    const step = only(text);
    expect(step.errors).toEqual([at(text, "A", { code: "unknown-yarn", label: "A" })]);
    expect(step.yarn).toBeNull();
  });

  it.each(["sc 6, change to light blue", "change to LIGHT BLUE, sc 6"])(
    "matches a multi-word label in '%s'",
    (text) => {
      const step = only(text, { yarns: ["MC", "light blue"] });
      expect(step.errors).toEqual([]);
      expect(step.yarn).toBe("light blue");
      expect(step.count).toBe(6);
    },
  );

  it("matches a label that is also an Abbreviation", () => {
    const step = only("change to sc, sc 6", { yarns: ["MC", "sc"] });
    expect(step.errors).toEqual([]);
    expect(step.yarn).toBe("sc");
  });
});

describe("Aliases", () => {
  const shell: AliasSource = { name: "shell", definition: "5 dc in next st" };

  describe("with a definition", () => {
    it.each<[string, number, number]>([
      ["5 dc in next st", 1, 5],
      ["(dc, ch 1, dc) in next st", 1, 2],
      ["(dc, ch 1, dc) in same st", 0, 2],
      ["3 dc in next ch-1 sp", 0, 3],
      ["dc3tog", 3, 1],
      ["sc, inc", 2, 3],
      ["sc2tog, sc2tog", 4, 2],
      ["(sc, ch 1) x 3", 3, 3],
      ["dc in next 3 sts", 3, 3],
      ["sk 2, 5 dc in next st, sk 2", 5, 5],
      ["ch 3, sl st in same st", 0, 1],
      ["ch 3, sl st in 3rd ch from hook", 0, 1], // a picot: into chains just made
      ["sc, ch 3, sl st in 3rd ch from hook", 1, 2],
      ["ch 3", 0, 0],
      ["sc 100", 100, 100], // the pool is unlimited
    ])("'%s' works %i and makes %i", (definition, works, makes) => {
      expect(aliasOf({ name: "special", definition })).toEqual({
        works,
        makes,
        nameError: null,
        errors: [],
      });
    });

    it.each<[string, string]>([
      ["sc, turn", "turn"],
      ["sc, join", "join"],
      ["MR, 6 sc", "MR"],
      ["magic ring, 6 sc", "magic ring"],
      ["sc, fasten off", "fasten off"],
      ["sc, change to A", "change to A"],
      ["sc around", "around"],
      ["dc in each st across", "in each st across"],
      ["sc to last 2 sts", "to last 2 sts"],
      ["sc in each st to last st", "in each st to last st"],
      ["6 sc in MR", "in MR"],
      ["6 sc in ring", "in ring"],
      ["6 sc in magic ring", "in magic ring"],
      ["(sc, inc) around", "around"],
      ["[sc, inc] to last st", "to last st"],
      ["(sc, dc) in each st around", "in each st around"],
    ])("may not use '%s'", (definition, part) => {
      expect(aliasOf({ name: "special", definition }, ["A"])).toEqual({
        works: null,
        makes: null,
        nameError: null,
        errors: [at(definition, part, { code: "not-allowed-in-alias" })],
      });
    });

    it("may not use a turning chain that counts", () => {
      const alias = aliasOf({ name: "special", definition: "ch 3 (counts as dc), dc" });
      expect(alias.errors.map((error) => error.code)).toEqual(["not-allowed-in-alias"]);
      expect(alias.works).toBeNull();
    });

    it.each<[string, string, { readonly code: StepError["code"]; readonly name?: string }]>([
      ["  sc, foo ", "foo", { code: "unknown-abbreviation", name: "foo" }],
      ["sc, yo", "yo", { code: "not-a-stitch", name: "yo" }],
      ["(sc, dc", "(", { code: "unclosed-group" }],
      ["sc2tog in next st", "in next st", { code: "placement-not-allowed" }],
      ["", "", { code: "empty-step" }],
    ])("reports the error of '%s' with offsets into the definition", (definition, part, error) => {
      expect(aliasOf({ name: "special", definition })).toEqual({
        works: null,
        makes: null,
        nameError: null,
        errors: [at(definition, part, error)],
      });
    });

    it("may not use another Alias", () => {
      const definition = "shell, sc";
      expect(aliasesOf([shell, { name: "double shell", definition }])[1]).toEqual({
        works: null,
        makes: null,
        nameError: null,
        errors: [at(definition, "shell", { code: "unknown-abbreviation", name: "shell" })],
      });
    });
  });

  it("takes declared works and makes as they are", () => {
    expect(aliasOf({ name: "bobble", works: 1, makes: 1 })).toEqual({
      works: 1,
      makes: 1,
      nameError: null,
      errors: [],
    });
    expect(aliasOf({ name: "cross", works: 3, makes: 4 })).toMatchObject({ works: 3, makes: 4 });
  });

  describe("names", () => {
    it.each([
      "shell",
      "V-st",
      "big shell",
      "shell2",
      "crossed-dc",
      "dc cluster",
      "dc5tog CL",
      "écaille",
      "a".repeat(100),
    ])("'%s' is valid", (name) => {
      expect(aliasOf({ name, works: 1, makes: 1 }).nameError).toBeNull();
    });

    it.each([
      "",
      "   ",
      "2dc",
      "-st",
      "my_stitch",
      "v+st",
      "big!",
      "(shell)",
      "a,b",
      "sc,",
      "sc 2",
      "big 2",
      "ch3",
      "sc2",
      "sc3tog",
      "join dc",
      "dc blo",
      "turn around",
      "sc in next st",
      "shell x",
      "a".repeat(101),
    ])("'%s' is invalid", (name) => {
      expect(aliasOf({ name, works: 1, makes: 1 }).nameError).toBe("invalid");
    });

    it.each(
      "sc|SC|Sl St|ch|sk|inc|yo|BLO|tch|turn|join|MR|magic ring|fasten off|around|across".split(
        "|",
      ),
    )("'%s', an Abbreviation or a keyword, is invalid", (name) => {
      expect(aliasOf({ name, works: 1, makes: 1 }).nameError).toBe("invalid");
    });

    it("an invalid Alias is not looked up in Steps", () => {
      const step = after(2, "sc, dc", { aliases: [{ name: "sc,", works: 1, makes: 5 }] });
      expect(step.errors).toEqual([]);
      expect(step.count).toBe(2);
    });

    it("an invalid name that means nothing else is an unknown word", () => {
      const name = "a".repeat(101);
      expect(only(name, { aliases: [{ name, works: 1, makes: 1 }] }).errors).toEqual([
        at(name, name, { code: "unknown-abbreviation", name }),
      ]);
    });

    it("a taken Alias does not replace the earlier one", () => {
      const step = after(1, "shell", { aliases: [shell, { name: "Shell", works: 1, makes: 3 }] });
      expect(step.errors).toEqual([]);
      expect(step.count).toBe(5);
    });

    it("the second Alias of a name is taken, whatever its case", () => {
      const aliases = aliasesOf([shell, { name: "Shell", works: 1, makes: 1 }]);
      expect(aliases.map((alias) => alias.nameError)).toEqual([null, "taken"]);
    });

    it("an Alias named like an Abbreviation does not replace it", () => {
      const step = after(1, "sc", { aliases: [{ name: "sc", definition: "5 dc in next st" }] });
      expect(step.errors).toEqual([]);
      expect(step.count).toBe(1);
    });
  });

  describe("used in a Step", () => {
    const aliases: ReadonlyArray<AliasSource> = [
      shell, // works 1, makes 5
      { name: "V-st", definition: "(dc, ch 1, dc) in next st" }, // works 1, makes 2
      { name: "big", works: 3, makes: 1 },
      { name: "beg-dc", works: 0, makes: 1 },
    ];

    itLeaves(
      [
        [1, "shell", 5],
        [1, "shell in next st", 5],
        [1, "SHELL in next st", 5],
        [1, "shell BLO", 5],
        [2, "2 shell", 10],
        [2, "shell 2", 10],
        [2, "shell in next 2 sts", 10],
        [1, "2 shell in next st", 10],
        [4, "shell around", 20],
        [3, "sc 3, shell in same st", 8],
        [5, "sc, shell to last st, sc", 17], // 1 + 3 x 5 + 1
        [2, "(sc, shell) around", 6],
        [1, "(shell, ch 1) in next st", 5],
        [1, "v-ST", 2],
        [2, "sc 2, V-st in next ch-1 sp", 4],
        [3, "big", 1],
        [6, "2 big", 2],
        [6, "big around", 2],
        [2, "beg-dc, sc 2", 3],
        [2, "beg-dc in same sp, sc 2", 3],
      ],
      { aliases },
    );

    itRejects(
      "placement-not-allowed",
      [
        ["big in next st", "in next st"],
        ["big in same st", "in same st"],
        ["2 big around", "around"],
        ["(sc, big) in next st", "big"],
        ["beg-dc in next st", "in next st"],
        ["beg-dc around", "around"],
      ],
      { aliases },
    );

    it("is checked against what is left", () => {
      const text = "sc, big";
      expect(after(3, text, { aliases }).errors).toEqual([
        at(text, "big", { code: "too-many-stitches", needs: 3, left: 2 }),
      ]);
    });

    it("goes into a chain counted from the hook", () => {
      const step = lastStep(["ch 5", "V-st in 5th ch from hook"], { aliases });
      expect(step.errors).toEqual([]);
      expect(step.count).toBe(2);
    });
  });

  describe("with a name of several words", () => {
    const aliases: ReadonlyArray<AliasSource> = [
      shell, // makes 5
      { name: "shell cluster", works: 1, makes: 3 },
      { name: "dc cluster", works: 1, makes: 4 },
    ];

    itLeaves(
      [
        [2, "shell cluster, shell", 8],
        [2, "shell, shell cluster", 8],
        [1, "Shell   Cluster in next st", 3],
        [2, "shell cluster 2", 6],
        [2, "2 shell cluster", 6],
        [2, "dc cluster, dc", 5], // longer than the Abbreviation dc
        [2, "dc, dc cluster in next st", 5],
      ],
      { aliases },
    );
  });

  describe("with declared works or makes that are not integers from 0 to 10 000", () => {
    it("accepts the bounds", () => {
      expect(aliasOf({ name: "wide", works: 0, makes: 10000 })).toEqual({
        works: 0,
        makes: 10000,
        nameError: null,
        errors: [],
      });
    });

    it.each<[number, number]>([
      [1.5, 1],
      [-1, 1],
      [1, 10001],
      [Number.NaN, 1],
      [1, Number.POSITIVE_INFINITY],
    ])("works %d, makes %d is broken", (works, makes) => {
      const aliases = [{ name: "odd", works, makes }];
      expect(aliasesOf(aliases)[0]).toMatchObject({ works: null, makes: null, nameError: null });
      const text = "sc, odd";
      const step = only(text, { aliases });
      expect(step.errors).toEqual([at(text, "odd", { code: "broken-alias", name: "odd" })]);
      expect(step.count).toBeNull();
    });
  });

  describe("with errors", () => {
    const aliases: ReadonlyArray<AliasSource> = [{ name: "bad", definition: "sc, foo" }];

    it("has no works or makes", () => {
      expect(aliasesOf(aliases)[0]).toMatchObject({ works: null, makes: null, nameError: null });
    });

    it("is flagged where a Step uses it", () => {
      const text = "sc, bad, dc";
      const step = only(text, { aliases });
      expect(step.errors).toEqual([at(text, "bad", { code: "broken-alias", name: "bad" })]);
      expect(step.count).toBeNull();
    });
  });
});

/** `sc` inside `depth` nested groups. */
const nested = (depth: number): string => `${"(".repeat(depth)}sc${")".repeat(depth)}`;

describe("limits", () => {
  it("accepts a COUNT of 10 000", () => {
    const step = only("sc 10000");
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(10000);
  });

  it.each<[string, string]>([
    ["10001 sc", "10001"],
    ["sc 10001", "10001"],
    ["(sc) x 10001", "10001"],
    ["(sc) 10001 times", "10001"],
    ["sc in next 10001 sts", "10001"],
    ["sc 99999999999999999999", "99999999999999999999"],
  ])("flags the count above 10 000 in '%s'", (text, number) => {
    const step = only(text);
    expect(step.errors).toEqual([at(text, number, { code: "invalid-count" })]);
    expect(step.count).toBeNull();
  });

  it("accepts groups nested 20 deep", () => {
    const step = after(1, nested(20));
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(1);
  });

  it("flags the opening bracket of a group nested 21 deep", () => {
    const text = nested(21);
    const step = only(text);
    // The 21st bracket follows the 20 that are allowed.
    expect(step.errors).toEqual([
      { code: "too-large", start: "(".repeat(20).length, end: "(".repeat(21).length },
    ]);
    expect(step.count).toBeNull();
  });

  it("is exact within the limits", () => {
    expect(only("((sc) x 101) x 100")).toMatchObject({ errors: [], count: 10100 });
    // Each time works 1 + the rest and makes 2 + the rest: 10 + 200.
    expect(lastStep([ring(10), ["inc, (sc) around", 200]])).toMatchObject({
      errors: [],
      count: 210,
    });
  });

  it("flags a Step that takes more than a million evaluations", () => {
    const text = "  ((sc) x 10000) x 10000 ";
    const step = only(text);
    expect(step.errors).toEqual([at(text, "((sc) x 10000) x 10000", { code: "too-large" })]);
    expect(step.count).toBeNull();
  });

  it("flags a Step whose Repeats take more than a million evaluations", () => {
    const text = "inc, (sc) around"; // one more stitch, and one more evaluation, each time
    const step = lastStep([ring(6), [text, 1_000_000_000]]);
    expect(step.errors).toEqual([at(text, text, { code: "too-large" })]);
    expect(step.count).toBeNull();
  });

  it("works out any number of Repeats that leave what they started with", () => {
    const step = lastStep([ring(10000), ["((sc) x 100) x 100", 1_000_000_000]]);
    expect(step.errors).toEqual([]);
    expect(step.count).toBe(10000);
  });

  it("flags a count that outgrows the safe integers", () => {
    const text = "inc around"; // 10 000 x 2^60
    const step = lastStep([ring(10000), [text, 60]]);
    expect(step.errors).toEqual([at(text, text, { code: "too-large" })]);
    expect(step.count).toBeNull();
  });

  describe("on hostile input, never throws", () => {
    it("2000 nested brackets in a Step", () => {
      const step = only(nested(2000));
      expect(step.errors.map((error) => error.code)).toContain("too-large");
      expect(step.count).toBeNull();
    });

    it("2000 nested brackets in an Alias definition", () => {
      const alias = aliasOf({ name: "deep", definition: nested(2000) });
      expect(alias.errors.length).toBeGreaterThan(0);
      expect(alias).toMatchObject({ works: null, makes: null });
    });

    it("an Alias name of 10 000 words", () => {
      const name = Array.from({ length: 10000 }, () => "shell").join(" ");
      expect(aliasOf({ name, works: 1, makes: 1 }).nameError).toBe("invalid");
    });

    it("a valid Step of 100 kB", () => {
      const step = only(`${"sc, ".repeat(25000)}sc`);
      expect(step.errors).toEqual([]);
      expect(step.count).toBe(25001);
    });

    it("100 kB of noise", () => {
      const step = only("(]!@#$ ×, ".repeat(10000));
      expect(step.errors.length).toBeGreaterThan(0);
      expect(step.count).toBeNull();
    });
  });
});
