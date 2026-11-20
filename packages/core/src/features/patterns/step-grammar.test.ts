import { assert, describe, it } from "vitest";

import type { AliasSource, PatternSource, StepAnalysis, StepError } from "./step-grammar.ts";

import { analyzePattern } from "./step-grammar.ts";

type Line =
  | string
  | { readonly text: string; readonly repeat: number }
  | { readonly section: string };

const toSource = (line: Line): PatternSource["lines"][number] =>
  typeof line === "string"
    ? { kind: "step", text: line, repeat: 1 }
    : "section" in line
      ? { kind: "section", title: line.section }
      : { kind: "step", ...line };

const analyze = (
  lines: ReadonlyArray<Line>,
  options: { aliases?: ReadonlyArray<AliasSource>; yarns?: ReadonlyArray<string> } = {},
) =>
  analyzePattern({
    lines: lines.map(toSource),
    aliases: options.aliases ?? [],
    yarns: options.yarns ?? [],
  });

const steps = (...args: Parameters<typeof analyze>): Array<StepAnalysis> =>
  analyze(...args).lines.filter((line) => line.kind === "step");

/** The last Step of the lines, the earlier ones setting up what it works into. */
const last = (...args: Parameters<typeof analyze>): StepAnalysis => steps(...args).at(-1)!;

const counts = (...args: Parameters<typeof analyze>) => steps(...args).map((step) => step.count);

const labels = (...args: Parameters<typeof analyze>) =>
  steps(...args).map((step) =>
    step.label === null
      ? null
      : step.label.from === step.label.to
        ? `${step.label.kind} ${step.label.from}`
        : `${step.label.kind} ${step.label.from}-${step.label.to}`,
  );

/** The Step's errors as `code@text they span`, plus their payload when asked for. */
const errorsOf = (text: string, before: ReadonlyArray<Line> = [], options = {}) =>
  last([...before, text], options).errors.map(
    (error) => `${error.code}@${text.slice(error.start, error.end)}`,
  );

const errorOf = (text: string, before: ReadonlyArray<Line> = [], options = {}): StepError => {
  const { errors } = last([...before, text], options);
  assert.lengthOf(errors, 1);
  return errors[0];
};

const ring = "6 sc in MR";

const nested = (depth: number) => `${"(".repeat(depth)}sc${")".repeat(depth)} x 2, sc`;

describe("counting plain stitches", () => {
  it("counts a magic ring round", () => {
    assert.deepStrictEqual(counts(["6 sc in MR"]), [6]);
    assert.deepStrictEqual(counts(["MR, 6 sc in ring"]), [6]);
    assert.deepStrictEqual(counts(["magic ring, 6 sc in magic ring"]), [6]);
  });

  it("works one stitch into each stitch without a placement", () => {
    assert.deepStrictEqual(counts([ring, "6 sc"]), [6, 6]);
    assert.deepStrictEqual(counts([ring, "sc 6"]), [6, 6]);
    assert.deepStrictEqual(counts([ring, "sc, sc, 2 sc, hdc, dc"]), [6, 6]);
  });

  it("applies each stitch's works and makes", () => {
    assert.deepStrictEqual(counts([ring, "6 inc"]), [6, 12]);
    assert.deepStrictEqual(counts([ring, "3 sc2tog"]), [6, 3]);
    assert.deepStrictEqual(counts([ring, "3 dec"]), [6, 3]);
    assert.deepStrictEqual(counts([ring, "sc, sk, sc, sk 2, sc"]), [6, 3]);
    assert.deepStrictEqual(counts([ring, "2 sl st, 4 sc"]), [6, 6]);
  });

  it("computes <plain stitch>Ntog", () => {
    assert.deepStrictEqual(counts([ring, "2 sc3tog"]), [6, 2]);
    assert.deepStrictEqual(counts([ring, "dc5tog, sc"]), [6, 2]);
    assert.deepStrictEqual(counts([ring, "BPdc2tog, 4 sc"]), [6, 5]);
    assert.deepStrictEqual(errorsOf("inc2tog"), ["unknown-abbreviation@inc2tog"]);
    assert.deepStrictEqual(errorsOf("sc1tog"), ["unknown-abbreviation@sc1tog"]);
    assert.deepStrictEqual(counts(["10 sc in MR", "sc10tog"]), [10, 1]);
    assert.deepStrictEqual(errorsOf("sc10001tog"), ["unknown-abbreviation@sc10001tog"]);
  });

  it("matches case-insensitively with free whitespace", () => {
    assert.deepStrictEqual(counts(["6 SC in mr", "  6   Sc  ", "2 SC2TOG,2 sl   st"]), [6, 6, 4]);
    assert.deepStrictEqual(counts([ring, "6sc", "sc6", "ch1, 6 sc"]), [6, 6, 6, 6]);
  });

  it("ignores BLO and FLO", () => {
    assert.deepStrictEqual(counts([ring, "6 sc BLO", "sc FLO around"]), [6, 6, 6]);
  });

  it("makes nothing of a chain", () => {
    assert.deepStrictEqual(counts([ring, "ch 1, 6 sc, ch 3"]), [6, 6]);
  });
});

describe("placements", () => {
  it("in next st(s): needs the stitches, makes count times each", () => {
    assert.deepStrictEqual(counts([ring, "2 sc in next st, sc in next 5 sts"]), [6, 7]);
    assert.deepStrictEqual(counts([ring, "2 dc in each of next 6 sts"]), [6, 12]);
    assert.deepStrictEqual(counts([ring, "sc in first st, 4 sc, sc in last st"]), [6, 6]);
  });

  it("in same st / sp and chain spaces need nothing", () => {
    assert.deepStrictEqual(counts([ring, "sc, sc in same st, 5 sc"]), [6, 7]);
    assert.deepStrictEqual(
      counts([ring, "3 dc in next ch-1 sp, dc in ch-3 sp, dc in next sp, dc in same sp, 6 sc"]),
      [6, 12],
    );
  });

  it("in Nth ch from hook needs N chains", () => {
    assert.deepStrictEqual(counts(["ch 11, sc in 2nd ch from hook, sc in each ch across"]), [10]);
    assert.deepStrictEqual(counts(["ch 12, dc in 4th ch from hook, dc across"]), [9]);
  });

  it("counts the skipped chains as a stitch when the Step says so", () => {
    assert.deepStrictEqual(
      counts(["ch 23", "dc in 4th ch from hook (skipped chs count as dc), dc in each ch across"]),
      [23, 21],
    );
    assert.deepStrictEqual(
      counts(["ch 12, 2 dc in 4th ch from hook ( skipped  chs count as st ), dc across"]),
      [11],
    );
    assert.deepStrictEqual(
      counts(["ch 6, (sc, dc) in 2nd ch from hook (skipped chs count as st), sc across"]),
      [7],
    );
    assert.deepStrictEqual(errorsOf("ch 6, sc in 2nd ch from hook (skipped chs count as foo)"), [
      "unexpected-text@(skipped chs count as foo)",
    ]);
    assert.deepStrictEqual(errorsOf("ch 6, sc in 2nd ch from hook (skipped chs), 4 sc"), [
      "unexpected-text@(skipped chs)",
    ]);
    assert.deepStrictEqual(errorsOf("sc in next st (skipped chs count as st)", [ring]), [
      "unexpected-text@(skipped chs count as st)",
    ]);
  });

  it("counts chains off from the hook only on a foundation chain", () => {
    assert.deepStrictEqual(counts(["ch 21", "sc in 2nd ch from hook, sc across"]), [21, 20]);
    assert.deepStrictEqual(
      counts(["ch 21", "turn", "sc in 2nd ch from hook, sc across"]),
      [21, 21, 20],
    );
    assert.deepStrictEqual(counts([ring, "ch 3, sl st in 3rd ch from hook, 6 sc"]), [6, 7]);
    assert.deepStrictEqual(
      counts(["ch 7", "sc in 2nd ch from hook, sc across", "sc in 2nd ch from hook, 6 sc"]),
      [7, 6, 7],
    );
    assert.deepStrictEqual(counts(["sc in 2nd ch from hook, 6 sc"]), [7]);
  });

  it("around / across use up everything left", () => {
    assert.deepStrictEqual(counts([ring, "sc around"]), [6, 6]);
    assert.deepStrictEqual(counts([ring, "inc around"]), [6, 12]);
    assert.deepStrictEqual(counts([ring, "2 sc in each st around"]), [6, 12]);
    assert.deepStrictEqual(counts([ring, "sc2tog across"]), [6, 3]);
    assert.deepStrictEqual(counts([ring, "2 sc, sc in each st across"]), [6, 6]);
  });

  it("to last leaves stitches for what follows", () => {
    assert.deepStrictEqual(counts([ring, "sc to last st, inc"]), [6, 7]);
    assert.deepStrictEqual(counts([ring, "sc in each st to last 2 sts, sc2tog"]), [6, 5]);
    assert.deepStrictEqual(counts([ring, "inc to last 2 sts, 2 sc"]), [6, 10]);
  });

  it("sk drops the word in", () => {
    assert.deepStrictEqual(
      counts([ring, "sk next st, sc, sk next 2 sts, sc, sk next ch-1 sp, sc"]),
      [6, 3],
    );
  });

  it("refuses a placement the stitch cannot take", () => {
    assert.deepStrictEqual(errorsOf("sc2tog in next st", [ring]), [
      "placement-not-allowed@in next st",
    ]);
    assert.deepStrictEqual(errorsOf("ch 2 in next st", [ring]), [
      "placement-not-allowed@in next st",
    ]);
    assert.deepStrictEqual(errorsOf("sc2tog in same st", [ring]), [
      "placement-not-allowed@in same st",
    ]);
    assert.deepStrictEqual(errorsOf("ch 2 around", [ring]), ["placement-not-allowed@around"]);
    assert.deepStrictEqual(errorsOf("2 sc2tog around", [ring]), ["placement-not-allowed@around"]);
    assert.deepStrictEqual(errorsOf("2 sc around", [ring]), ["placement-not-allowed@around"]);
    assert.deepStrictEqual(errorsOf("2 sc to last st, sc", [ring]), [
      "placement-not-allowed@to last st",
    ]);
    assert.deepStrictEqual(errorsOf("2 sc2tog in each st around", [ring]), [
      "placement-not-allowed@in each st around",
    ]);
    assert.deepStrictEqual(counts([ring, "2 sc in each st to last st, sc2tog in each st across"]), [
      6,
      null,
    ]);
    assert.deepStrictEqual(
      counts([ring, "2 sc in each st to last 2 sts, dec in each st across"]),
      [6, 9],
    );
    assert.deepStrictEqual(errorsOf("dec in 2nd ch from hook", [ring]), [
      "placement-not-allowed@in 2nd ch from hook",
    ]);
  });
});

describe("chains", () => {
  it("starts from a foundation chain", () => {
    assert.deepStrictEqual(counts(["ch 11", "sc in 2nd ch from hook, sc across"]), [11, 10]);
    assert.deepStrictEqual(counts(["ch 10, turn"]), [10]);
    assert.deepStrictEqual(counts(["11 ch, sk, 10 sc"]), [10]);
  });

  it("only when nothing came before and it is the first stitch, plain and top level", () => {
    assert.deepStrictEqual(errorsOf("sc, ch 5, 5 sc"), []);
    assert.deepStrictEqual(counts(["sc, ch 5, 5 sc"]), [6]);
    assert.deepStrictEqual(counts(["(ch 5), 5 sc"]), [5]);
    assert.deepStrictEqual(errorsOf("ch 5, 5 sc", [ring]), ["stitches-left@ch 5, 5 sc"]);
  });

  it("checks what follows a foundation chain worked from the hook", () => {
    assert.deepStrictEqual(errorOf("ch 5, sc in 2nd ch from hook, 4 sc"), {
      code: "too-many-stitches",
      needs: 4,
      left: 3,
      start: 30,
      end: 34,
    });
    assert.deepStrictEqual(errorOf("ch 5, (sc in 2nd ch from hook), 2 sc"), {
      code: "stitches-left",
      left: 1,
      start: 0,
      end: 36,
    });
  });

  it("takes any other first chain for an ordinary one, on work picked up from elsewhere", () => {
    assert.deepStrictEqual(last(["ch 1, sc 6"]), {
      kind: "step",
      label: null,
      count: 6,
      yarn: null,
      errors: [],
    });
    assert.deepStrictEqual(errorsOf("ch 21, sc across"), ["nothing-to-work-into@sc across"]);
  });

  it("a turning chain counts only when the Step says so", () => {
    assert.deepStrictEqual(counts([ring, "ch 3, dc across"]), [6, 6]);
    assert.deepStrictEqual(counts([ring, "ch 3 (counts as dc), dc across"]), [6, 6]);
    assert.deepStrictEqual(counts([ring, "ch 3 (counts as dc), 6 dc"]), [6, null]);
    assert.deepStrictEqual(counts([ring, "turn, ch 2 ( counts  as st ), 5 hdc"]), [6, 6]);
    assert.deepStrictEqual(counts(["ch 3 (counts as dc), 11 dc in ring"]), [12]);
  });

  it("a counting chain must be the first stitch, at top level, on a ch", () => {
    assert.deepStrictEqual(errorsOf("sc, ch 3 (counts as dc), 4 dc", [ring]), [
      "counts-as-misplaced@(counts as dc)",
    ]);
    assert.deepStrictEqual(errorsOf("(ch 3 (counts as dc), 5 dc)", [ring]), [
      "counts-as-misplaced@(counts as dc)",
    ]);
    assert.deepStrictEqual(errorsOf("sc (counts as dc), 5 dc", [ring]), [
      "counts-as-misplaced@(counts as dc)",
    ]);
    assert.deepStrictEqual(errorsOf("ch 3 (counts as foo)", [ring]), ["unknown-abbreviation@foo"]);
    assert.deepStrictEqual(errorsOf("ch 3 (counts as dc", [ring]), ["unclosed-group@("]);
  });
});

describe("groups", () => {
  it("works a plain group once and x N groups N times", () => {
    assert.deepStrictEqual(counts([ring, "(sc, inc), 4 sc"]), [6, 7]);
    assert.deepStrictEqual(counts([ring, "(sc, inc) x 3"]), [6, 9]);
    assert.deepStrictEqual(counts([ring, "[sc, inc] x3"]), [6, 9]);
    assert.deepStrictEqual(counts([ring, "(sc, inc) × 3"]), [6, 9]);
    assert.deepStrictEqual(counts([ring, "(sc, inc) 3 times"]), [6, 9]);
    assert.deepStrictEqual(counts([ring, "inc around", "[(sc, inc) x 2, 2 sc] x 2"]), [6, 12, 16]);
  });

  it("repeats an around / across group until the pool is used up", () => {
    assert.deepStrictEqual(counts([ring, "(sc, inc) around"]), [6, 9]);
    assert.deepStrictEqual(counts([ring, "[sc in next 2 sts, inc] across"]), [6, 8]);
    assert.deepStrictEqual(counts([ring, "sc, (inc) to last st, sc"]), [6, 10]);
    assert.deepStrictEqual(counts([ring, "(sc, sc2tog) to last 3 sts, 3 sc"]), [6, 5]);
    assert.deepStrictEqual(counts([ring, "(sc, ch 1, sk) around"]), [6, 3]);
  });

  it("puts an in each group into every stitch instead of repeating it", () => {
    assert.deepStrictEqual(counts([ring, "(sc, dc) in each st around"]), [6, 12]);
    assert.deepStrictEqual(counts([ring, "(sc, dc) in each st across"]), [6, 12]);
    assert.deepStrictEqual(counts([ring, "(sc, dc) in each st to last 2 sts, 2 sc"]), [6, 10]);
    assert.deepStrictEqual(counts([ring, "(sc, ch 1, sk) in each st around"]), [6, 6]);
    assert.deepStrictEqual(errorsOf("(sc in next st, dc) in each st around", [ring]), [
      "placement-not-allowed@in next st",
    ]);
    assert.deepStrictEqual(errorsOf("(sc, sc2tog) in each st to last st, sc", [ring]), [
      "placement-not-allowed@sc2tog",
    ]);
    assert.deepStrictEqual(errorsOf("(sc, dc) in each st around"), [
      "nothing-to-work-into@(sc, dc) in each st around",
    ]);
    assert.deepStrictEqual(errorOf("(sc, dc) in each st to last 7 sts", [ring]), {
      code: "too-many-stitches",
      needs: 7,
      left: 6,
      start: 0,
      end: 33,
    });
  });

  it("reports a group that does not fit evenly", () => {
    assert.deepStrictEqual(errorOf("sc, (sc, inc) around", [ring]), {
      code: "uneven-repeat",
      left: 5,
      start: 4,
      end: 20,
    });
    assert.deepStrictEqual(errorOf("sc2tog, sc2tog around", [ring, "7 sc in MR"]), {
      code: "uneven-repeat",
      left: 5,
      start: 8,
      end: 21,
    });
  });

  it("reports a group that works nothing, once", () => {
    assert.deepStrictEqual(errorsOf("(ch 1, sc in same st) around", [ring]), [
      "repeat-works-nothing@(ch 1, sc in same st) around",
    ]);
  });

  it("puts a whole group into one place", () => {
    assert.deepStrictEqual(counts([ring, "(2 dc, ch 1, 2 dc) in next st, 5 sc"]), [6, 9]);
    assert.deepStrictEqual(counts([ring, "(sc, dc) in each of next 6 sts"]), [6, 12]);
    assert.deepStrictEqual(counts([ring, "(sc, (dc, ch 1) x 2) in same st, 6 sc"]), [6, 9]);
    assert.deepStrictEqual(counts(["MR, (3 dc, ch 2, 3 dc) in ring"]), [6]);
  });

  it("refuses placements and decreases inside a placed group", () => {
    assert.deepStrictEqual(errorsOf("(sc in next st, dc) in next st, 5 sc", [ring]), [
      "placement-not-allowed@in next st",
    ]);
    assert.deepStrictEqual(errorsOf("(sc, sc2tog) in next st", [ring]), [
      "placement-not-allowed@sc2tog",
    ]);
    assert.deepStrictEqual(errorsOf("(sc, (dc) around) in next st", [ring]), [
      "placement-not-allowed@around",
    ]);
  });

  it("keeps turn, join, MR and fasten off at top level", () => {
    assert.deepStrictEqual(errorsOf("(sc, turn) x 6", [ring]), ["not-allowed-in-group@turn"]);
    assert.deepStrictEqual(errorsOf("(join, MR, fasten off, magic ring)", [ring]), [
      "not-allowed-in-group@join",
      "not-allowed-in-group@MR",
      "not-allowed-in-group@fasten off",
      "not-allowed-in-group@magic ring",
    ]);
  });
});

describe("checking against the previous Step", () => {
  it("reports an item needing more than is left", () => {
    assert.deepStrictEqual(errorOf("4 sc, 3 inc", [ring]), {
      code: "too-many-stitches",
      needs: 3,
      left: 2,
      start: 6,
      end: 11,
    });
    assert.deepStrictEqual(errorOf("(sc, inc) x 4", [ring]), {
      code: "too-many-stitches",
      needs: 1,
      left: 0,
      start: 1,
      end: 3,
    });
    assert.deepStrictEqual(errorOf("sc to last 7 sts", [ring]), {
      code: "too-many-stitches",
      needs: 7,
      left: 6,
      start: 0,
      end: 16,
    });
  });

  it("reports stitches left, over the trimmed text", () => {
    assert.deepStrictEqual(errorOf("  5 sc ", [ring]), {
      code: "stitches-left",
      left: 1,
      start: 2,
      end: 6,
    });
  });

  it("does not check a Step that starts a piece", () => {
    assert.deepStrictEqual(counts([ring, "MR, 8 sc in ring"]), [6, 8]);
    assert.deepStrictEqual(counts([ring, "8 sc in MR"]), [6, 8]);
    assert.deepStrictEqual(counts([ring, "MR, ch 1, 8 sc in ring, join"]), [6, 8]);
  });

  it("checks nothing when nothing came before, except around / across / to last", () => {
    assert.deepStrictEqual(counts(["6 sc", "6 sc"]), [6, 6]);
    assert.deepStrictEqual(errorsOf("sc around"), ["nothing-to-work-into@sc around"]);
    assert.deepStrictEqual(errorsOf("sc, (sc, inc) across"), [
      "nothing-to-work-into@(sc, inc) across",
    ]);
    assert.deepStrictEqual(errorsOf("sc to last st"), ["nothing-to-work-into@sc to last st"]);
    assert.deepStrictEqual(errorsOf("MR, sc around", [ring]), ["nothing-to-work-into@sc around"]);
  });

  it("stops checking after a Step with errors until one starts afresh", () => {
    const [, broken, unchecked, around, afresh, checked] = steps([
      ring,
      "7 sc",
      "40 sc, foo",
      "sc around",
      "MR, 6 sc in ring",
      "7 sc",
    ]);
    assert.deepStrictEqual(
      broken.errors.map((error) => error.code),
      ["too-many-stitches"],
    );
    assert.strictEqual(broken.count, null);
    assert.deepStrictEqual(
      unchecked.errors.map((error) => error.code),
      ["unknown-abbreviation"],
    );
    assert.deepStrictEqual(around, { ...around, count: null, errors: [] });
    assert.strictEqual(afresh.count, 6);
    assert.deepStrictEqual(
      checked.errors.map((error) => error.code),
      ["too-many-stitches"],
    );
  });

  it("starts afresh in a new Section", () => {
    assert.deepStrictEqual(counts([ring, "foo", { section: "Arm" }, "ch 9", "8 sc, sk"]), [
      6,
      null,
      9,
      8,
    ]);
  });

  it("leaves the pool alone in a Step with no stitch other than plain chains", () => {
    assert.deepStrictEqual(
      counts([ring, "ch 1, turn", "ch 3", { text: "ch 1", repeat: 3 }]),
      [6, 6, 6, 6],
    );
    assert.deepStrictEqual(counts([{ text: "ch 10", repeat: 2 }, "10 sc"]), [10, 10]);
    assert.deepStrictEqual(errorsOf("7 sc", [ring, "ch 1, turn"]), ["too-many-stitches@7 sc"]);
  });

  it("leaves the pool alone in a Step without stitches", () => {
    assert.deepStrictEqual(
      counts([ring, "turn", "change to A", "6 sc", "fasten off"], { yarns: ["A"] }),
      [6, 6, 6, 6, 6],
    );
    assert.deepStrictEqual(counts(["MR", "6 sc in ring", "MR", "sc"]), [0, 6, 0, 1]);
  });
});

describe("fasten off", () => {
  it("keeps the stitches left unworked in the count", () => {
    assert.deepStrictEqual(counts([ring, "sl st, fasten off"]), [6, 6]);
    assert.deepStrictEqual(counts([ring, "inc, fasten off"]), [6, 7]);
    assert.deepStrictEqual(counts(["6 sc in MR, fasten off"]), [6]);
  });

  it("still refuses to work more than is left", () => {
    assert.deepStrictEqual(errorsOf("7 sc, fasten off", [ring]), ["too-many-stitches@7 sc"]);
  });

  it("leaves nothing to work into, the numbering going on", () => {
    const pattern: ReadonlyArray<Line> = [ring, "fasten off", "ch 4", "ch 1, turn, 4 sc"];
    assert.deepStrictEqual(counts(pattern), [6, 6, 4, 4]);
    assert.deepStrictEqual(labels(pattern), ["round 1", null, null, "row 2"]);
    assert.deepStrictEqual(errorsOf("sc around", [ring, "fasten off"]), [
      "nothing-to-work-into@sc around",
    ]);
    assert.deepStrictEqual(counts([ring, { text: "2 sc, fasten off", repeat: 3 }]), [6, 2]);
  });

  it("starts afresh even after errors", () => {
    assert.deepStrictEqual(counts([ring, "foo", "sc, fasten off", "ch 4"]), [6, null, null, 4]);
    assert.deepStrictEqual(counts([ring, "foo, fasten off", "ch 4"]), [6, null, 4]);
  });
});

describe("Repeats", () => {
  it("evaluates the Step N times, each against what the previous time left", () => {
    assert.deepStrictEqual(counts([ring, { text: "inc around", repeat: 3 }]), [6, 48]);
    assert.deepStrictEqual(counts([ring, { text: "sc around", repeat: 5000 }]), [6, 6]);
    assert.deepStrictEqual(counts([{ text: "6 sc in MR", repeat: 2 }]), [6]);
  });

  it("reports an error found in a later Repeat once", () => {
    assert.deepStrictEqual(
      last([ring, { text: "sc2tog, sc around", repeat: 8 }]).errors.map((e) => e.code),
      ["too-many-stitches"],
    );
  });

  it("treats a Repeat below 1 or not whole as 1", () => {
    assert.deepStrictEqual(counts([ring, { text: "inc around", repeat: 0 }]), [6, 12]);
    assert.deepStrictEqual(counts([ring, { text: "inc around", repeat: 2.5 }]), [6, 12]);
    assert.deepStrictEqual(counts([ring, { text: "inc around", repeat: Number.NaN }]), [6, 12]);
  });

  it("counts past ten thousand passes", () => {
    assert.deepStrictEqual(counts(["((sc) x 101) x 100"]), [10_100]);
    assert.deepStrictEqual(
      counts(["10 sc in MR", { text: "inc, (sc) around", repeat: 200 }]),
      [10, 210],
    );
  });

  it("reports a Step too large to count, never a silent null", () => {
    const cases = [
      [ring, "(inc) around"],
      [ring, "inc around"],
      ["turn", " [[sc] x 10000] x 10000, sc "],
    ] as const;
    for (const [before, text] of cases) {
      const step = last([before, { text, repeat: 5000 }]);
      const { length } = text.trim();
      const start = text.indexOf(text.trim());
      assert.deepStrictEqual(step.errors, [{ code: "too-large", start, end: start + length }]);
      assert.strictEqual(step.count, null);
    }
    assert.deepStrictEqual(counts(["[[sc] x 10000] x 10000", "sc around"]), [null, null]);
    assert.deepStrictEqual(errorsOf("(sc) x 10001", [ring]), ["invalid-count@10001"]);
  });
});

describe("syntax errors", () => {
  it("reports an empty Step over the whole text", () => {
    assert.deepStrictEqual(errorOf(""), { code: "empty-step", start: 0, end: 0 });
    assert.deepStrictEqual(errorOf("   "), { code: "empty-step", start: 0, end: 3 });
  });

  it("reports unknown words and terms that are not worked", () => {
    assert.deepStrictEqual(errorOf("6 foo in MR"), {
      code: "unknown-abbreviation",
      name: "foo",
      start: 2,
      end: 5,
    });
    assert.deepStrictEqual(errorOf("2 yo"), { code: "not-a-stitch", name: "yo", start: 2, end: 4 });
    assert.deepStrictEqual(errorsOf("sh, rnd 2, 3"), [
      "not-a-stitch@sh",
      "not-a-stitch@rnd",
      "unexpected-text@3",
    ]);
  });

  it("reports what follows the part that parsed", () => {
    assert.deepStrictEqual(errorsOf("sc in the next st , dc", [ring]), [
      "unexpected-text@in the next st",
    ]);
    assert.deepStrictEqual(errorsOf("(sc, inc) x 3 around", [ring]), ["unexpected-text@around"]);
    assert.deepStrictEqual(errorsOf("turn now"), ["unexpected-text@now"]);
    assert.deepStrictEqual(errorsOf("6 sc in MR."), ["unexpected-text@."]);
  });

  it("reports stray commas", () => {
    assert.deepStrictEqual(errorOf("sc,, sc"), { code: "unexpected-text", start: 3, end: 4 });
    assert.deepStrictEqual(errorOf(", sc"), { code: "unexpected-text", start: 0, end: 1 });
    assert.deepStrictEqual(errorOf("sc, "), { code: "unexpected-text", start: 2, end: 3 });
    assert.deepStrictEqual(errorsOf(",,"), ["unexpected-text@,", "unexpected-text@,"]);
  });

  it("reports invalid counts", () => {
    assert.deepStrictEqual(errorsOf("0 sc"), ["invalid-count@0"]);
    assert.deepStrictEqual(errorOf("2 sc 3"), { code: "invalid-count", start: 5, end: 6 });
    assert.deepStrictEqual(errorsOf("(sc) x 0"), ["invalid-count@0"]);
    assert.deepStrictEqual(errorsOf("sc in next 0 sts"), ["invalid-count@0"]);
    assert.deepStrictEqual(errorsOf("sc in 0th ch from hook"), ["invalid-count@0"]);
  });

  it("reports bracket problems", () => {
    assert.deepStrictEqual(errorOf("sc, (sc, inc"), { code: "unclosed-group", start: 4, end: 5 });
    assert.deepStrictEqual(errorOf("sc), sc"), { code: "unmatched-close", start: 2, end: 3 });
    assert.deepStrictEqual(errorOf("sc, ( ) x 2"), { code: "empty-group", start: 4, end: 7 });
    assert.deepStrictEqual(errorsOf("(sc, inc] x 2"), [
      "unclosed-group@(",
      "unmatched-close@]",
      "unexpected-text@x 2",
    ]);
    assert.deepStrictEqual(errorsOf("[(sc, inc] x 2"), ["unclosed-group@("]);
  });

  it("refuses groups nested more than 20 deep, without reading them", () => {
    assert.deepStrictEqual(counts([nested(20)]), [3]);
    assert.deepStrictEqual(last([nested(21)]).errors, [{ code: "too-large", start: 20, end: 21 }]);
    assert.lengthOf(last(["[".repeat(5000)]).errors, 21);
    assert.lengthOf(last([`${"(".repeat(5000)}sc${")".repeat(5000)}`]).errors, 1);
  });

  it("recovers at the next comma to report every error of a Step", () => {
    assert.deepStrictEqual(errorsOf("foo bar (x, y), (baz, 0 sc, qux quux) x 2, yo, sc"), [
      "unknown-abbreviation@foo",
      "unknown-abbreviation@baz",
      "invalid-count@0",
      "unknown-abbreviation@qux",
      "not-a-stitch@yo",
    ]);
  });

  it("sorts errors by start", () => {
    const { errors } = last(["(sc in next st, foo) in next st, bar"]);
    const starts = errors.map((error) => error.start);
    assert.deepStrictEqual(
      starts,
      starts.toSorted((a, b) => a - b),
    );
    assert.lengthOf(errors, 3);
  });
});

describe("yarn", () => {
  const yarns = ["MC", "Light Blue", "b"];

  it("starts with the first Pattern Yarn and is null when none is declared", () => {
    assert.strictEqual(last([ring], { yarns }).yarn, "MC");
    assert.strictEqual(last([ring]).yarn, null);
  });

  it("changes on change to and carries across Steps and Sections", () => {
    assert.deepStrictEqual(
      steps([ring, "3 sc, change to light  blue, 3 sc", "sc around", { section: "Arm" }, ring], {
        yarns,
      }).map((step) => step.yarn),
      ["MC", "Light Blue", "Light Blue", "Light Blue"],
    );
    assert.deepStrictEqual(
      counts([ring, "(sc, change to B, sc, change to mc) x 3"], { yarns }),
      [6, 6],
    );
    assert.strictEqual(last([ring, "(sc, change to B, sc) x 3"], { yarns }).yarn, "b");
  });

  it("reports an undeclared yarn over its label and keeps the yarn", () => {
    const step = last(["change to Dark Red , 6 sc in MR"], { yarns });
    assert.deepStrictEqual(step.errors, [
      { code: "unknown-yarn", label: "Dark Red", start: 10, end: 18 },
    ]);
    assert.strictEqual(step.yarn, "MC");
    assert.strictEqual(step.count, null);
  });
});

describe("labels", () => {
  it("reads rounds from around, MR, in ring and join", () => {
    assert.deepStrictEqual(labels([ring, "inc around", "12 sc, join", "MR, sc"]), [
      "round 1",
      "round 2",
      "round 3",
      "round 4",
    ]);
  });

  it("reads rows from turn and across", () => {
    assert.deepStrictEqual(labels(["ch 11", "sc in 2nd ch from hook, sc across", "10 sc, turn"]), [
      null,
      "row 1",
      "row 2",
    ]);
  });

  it("gives no label to a Step without stitches, though it still tells its neighbours", () => {
    assert.deepStrictEqual(
      labels(["6 sc", "ch 1, turn", "6 sc", "join", "6 sc", "MR", "fasten off", "change to A"], {
        yarns: ["A"],
      }),
      ["row 1", null, "row 2", null, "round 3", null, null, null],
    );
    assert.deepStrictEqual(labels(["ch 5", { text: "ch 1", repeat: 3 }, "5 sc"]), [
      null,
      null,
      null,
    ]);
  });

  it("prefers round when a Step has both", () => {
    assert.deepStrictEqual(labels([ring, "sc around, turn"]), ["round 1", "round 2"]);
  });

  it("takes the kind of the previous labelled Step, else of the next one", () => {
    assert.deepStrictEqual(labels([ring, "6 sc", "6 sc, turn", "6 sc"]), [
      "round 1",
      "round 2",
      "row 3",
      "row 4",
    ]);
    assert.deepStrictEqual(labels(["6 sc", "ch 6, 6 sc", "sc around", "6 sc"]), [
      "round 1",
      "round 2",
      "round 3",
      "round 4",
    ]);
  });

  it("gives no label or number when nothing in the Section says round or row", () => {
    assert.deepStrictEqual(labels(["6 sc", { text: "6 sc", repeat: 3 }]), [null, null]);
    assert.deepStrictEqual(labels(["6 sc", { section: "Arm" }, ring, { section: "Leg" }, "sc"]), [
      null,
      "round 1",
      null,
    ]);
  });

  it("numbers from 1 in each Section, a Repeat of N taking N numbers", () => {
    assert.deepStrictEqual(
      labels([
        ring,
        { text: "sc around", repeat: 4 },
        "sc around",
        { section: "Arm" },
        "ch 5, turn",
        { text: "5 sc", repeat: 2 },
        "5 sc, turn",
      ]),
      ["round 1", "round 2-5", "round 6", null, "row 1-2", "row 3"],
    );
  });

  it("labels Steps with errors too", () => {
    assert.deepStrictEqual(labels([ring, "foo", "sc around"]), ["round 1", "round 2", "round 3"]);
  });
});

describe("Aliases", () => {
  const aliases: ReadonlyArray<AliasSource> = [
    { name: "V-st", definition: "(dc, ch 1, dc) in next st" },
    { name: "big shell", definition: "5 dc in next st" },
    { name: "picot", works: 0, makes: 0 },
    { name: "cross", definition: "sk, dc, dc in same st" },
    { name: "start", definition: "dc in 4th ch from hook (skipped chs count as dc)" },
  ];

  it("works out works and makes from a definition", () => {
    assert.deepStrictEqual(analyze([], { aliases }).aliases, [
      { works: 1, makes: 2, nameError: null, errors: [] },
      { works: 1, makes: 5, nameError: null, errors: [] },
      { works: 0, makes: 0, nameError: null, errors: [] },
      { works: 2, makes: 2, nameError: null, errors: [] },
      { works: 0, makes: 2, nameError: null, errors: [] },
    ]);
  });

  it("uses Aliases like stitches, longest name first", () => {
    assert.deepStrictEqual(counts([ring, "v-st around"], { aliases }), [6, 12]);
    assert.deepStrictEqual(
      counts([ring, "2 Big  Shell, picot, 4 sc, 3 picot"], { aliases }),
      [6, 14],
    );
    assert.deepStrictEqual(
      counts([ring, "(sc, picot) in next st, cross, 3 sc"], { aliases }),
      [6, 6],
    );
    assert.deepStrictEqual(
      counts([ring, "3 sc big"], { aliases: [...aliases, { name: "sc big", works: 2, makes: 1 }] }),
      [6, 3],
    );
  });

  it("refuses what a definition may not use", () => {
    const definition =
      "sc around, turn, join, MR, sc in ring, fasten off, change to A, ch 3 (counts as dc), dc to last st";
    const [alias] = analyze([], { aliases: [{ name: "odd", definition }], yarns: ["A"] }).aliases;
    assert.deepStrictEqual(
      alias.errors.map((error) => `${error.code}@${definition.slice(error.start, error.end)}`),
      [
        "around",
        "turn",
        "join",
        "MR",
        "in ring",
        "fasten off",
        "change to A",
        "ch 3 (counts as dc)",
        "to last st",
      ].map((text) => `not-allowed-in-alias@${text}`),
    );
    assert.deepStrictEqual([alias.works, alias.makes], [null, null]);
  });

  it("only knows Abbreviations in a definition", () => {
    const [, alias] = analyze([], {
      aliases: [aliases[0], { name: "double v", definition: "2 v-st" }],
    }).aliases;
    assert.deepStrictEqual(alias.errors, [
      { code: "unknown-abbreviation", name: "v-st", start: 2, end: 6 },
    ]);
  });

  it("refuses malformed and reserved names", () => {
    const names = ["", "2x", "v+st", "sc", "SL  ST", "dc4tog", "turn", "Magic Ring", "yo", "x"];
    names.push("shell 2", "ch3", "sc2", "join dc", "dc BLO", "sc in next st", "turn around");
    names.push("sc,", "sc (big)", "a".repeat(101), "a ".repeat(5000));
    assert.deepStrictEqual(
      analyze([], { aliases: names.map((name) => ({ name, works: 1, makes: 1 })) }).aliases.map(
        (alias) => `${alias.nameError} ${alias.works}`,
      ),
      names.map(() => "invalid null"),
    );
  });

  it("accepts names of several words, digits and hyphens", () => {
    const names = ["shell2", "x-st", "écaille", " puff  stitch ", "dc cluster", "dc5tog CL"];
    names.push("İlmek", "a".repeat(100));
    assert.deepStrictEqual(
      analyze([], { aliases: names.map((name) => ({ name, works: 1, makes: 1 })) }).aliases.map(
        (alias) => alias.nameError,
      ),
      names.map(() => null),
    );
  });

  it("refuses a name an earlier Alias took, which keeps it", () => {
    const duplicated = [...aliases, { name: "v-ST", works: 3, makes: 3 }];
    assert.deepStrictEqual(analyze([], { aliases: duplicated }).aliases.at(-1), {
      works: null,
      makes: null,
      nameError: "taken",
      errors: [],
    });
    assert.deepStrictEqual(counts([ring, "v-st around"], { aliases: duplicated }), [6, 12]);
  });

  it("keeps an invalid name out of Steps", () => {
    const invalid = [
      { name: "sc,", works: 5, makes: 5 },
      { name: "sc (big)", works: 5, makes: 5 },
      { name: "sc 2", works: 5, makes: 5 },
    ];
    assert.deepStrictEqual(last([ring, "sc, sc 2, (sc), 2 sc"], { aliases: invalid }), {
      kind: "step",
      label: { kind: "round", from: 2, to: 2 },
      count: 6,
      yarn: null,
      errors: [],
    });
  });

  it("matches a name whose lower case is longer than its upper case", () => {
    const dotted = [{ name: "İlmek", works: 1, makes: 2 }];
    assert.deepStrictEqual(counts([ring, "2 İlmek, İLMEK4"], { aliases: dotted }), [6, 12]);
  });

  it("refuses a definition or a declaration too large to count", () => {
    const definition = ` (${"(".repeat(5)}10000 sc${") x 10000".repeat(5)}) in next st`;
    const [huge, declared, deep] = analyze([], {
      aliases: [
        { name: "nested", definition },
        { name: "declared", works: 1, makes: 10_001 },
        { name: "deep", definition: `${"(".repeat(21)}sc${")".repeat(21)}` },
      ],
    }).aliases;
    assert.deepStrictEqual(huge, {
      works: null,
      makes: null,
      nameError: null,
      errors: [{ code: "too-large", start: 1, end: definition.length }],
    });
    assert.deepStrictEqual(declared, { works: null, makes: null, nameError: null, errors: [] });
    assert.deepStrictEqual(deep.errors, [{ code: "too-large", start: 20, end: 21 }]);
  });

  it("breaks an Alias with a bad definition or declaration", () => {
    const broken: ReadonlyArray<AliasSource> = [
      { name: "bad", definition: "2 foo" },
      { name: "empty", definition: " " },
      { name: "half", works: 0.5, makes: 1 },
      { name: "minus", works: 1, makes: -1 },
      { name: "v+st", works: 1, makes: 1 },
    ];
    const analysis = analyze([ring, "bad, 2 EMPTY, half in next st, minus, v+st"], {
      aliases: broken,
    });
    assert.deepStrictEqual(
      analysis.aliases.map((alias) => [alias.works, alias.makes, alias.errors.length]),
      [
        [null, null, 1],
        [null, null, 1],
        [null, null, 0],
        [null, null, 0],
        [null, null, 0],
      ],
    );
    assert.deepStrictEqual(analysis.lines.at(-1), {
      kind: "step",
      label: { kind: "round", from: 2, to: 2 },
      count: null,
      yarn: null,
      errors: [
        { code: "broken-alias", name: "bad", start: 0, end: 3 },
        { code: "broken-alias", name: "EMPTY", start: 7, end: 12 },
        { code: "broken-alias", name: "half", start: 14, end: 18 },
        { code: "broken-alias", name: "minus", start: 31, end: 36 },
        { code: "unknown-abbreviation", name: "v+st", start: 38, end: 42 },
      ],
    });
  });
});

describe("analyzePattern", () => {
  it("returns one entry per line and per Alias", () => {
    assert.deepStrictEqual(analyze([]), { lines: [], aliases: [] });
    assert.deepStrictEqual(analyze([{ section: "Body" }, ring], { yarns: ["A"] }), {
      lines: [
        { kind: "section" },
        {
          kind: "step",
          label: { kind: "round", from: 1, to: 1 },
          count: 6,
          yarn: "A",
          errors: [],
        },
      ],
      aliases: [],
    });
  });

  it("never throws, and keeps errors sorted and inside the text", () => {
    const pieces = "sc|2|inc|ch 3|(|)|[|]|,|,| |x 2|in next st|in next|around|to last|turn|MR|foo";
    const words = `${pieces}|sk next|(counts as dc)|change to|fasten off|in each st around|(skipped chs count as st)|in ring|0|×|ch-1 sp|in 2nd ch from hook`;
    const fragments = words.split("|");
    // A small linear congruential generator: the same texts on every run.
    let seed = 1;
    const pick = () => {
      seed = (seed * 48271) % 2147483647;
      return fragments[seed % fragments.length];
    };
    for (let run = 0; run < 3000; run++) {
      const text = Array.from({ length: 1 + (run % 9) }, pick).join(" ");
      const step = last([ring, { text, repeat: 1 + (run % 3) }], { yarns: ["A"] });
      const starts = step.errors.map((error) => error.start);
      assert.deepStrictEqual(
        starts,
        starts.toSorted((a, b) => a - b),
        text,
      );
      for (const { start, end } of step.errors) {
        assert.isTrue(0 <= start && start <= end && end <= text.length, text);
      }
      assert.strictEqual(step.count === null, step.errors.length > 0, text);
    }
  });

  it("works through an amigurumi ball", () => {
    assert.deepStrictEqual(
      counts([
        "MR, 6 sc in ring",
        "inc around",
        "(sc, inc) around",
        "(2 sc, inc) around",
        { text: "sc around", repeat: 4 },
        "(2 sc, dec) around",
        "(sc, dec) around",
        "dec around",
        "fasten off",
      ]),
      [6, 12, 18, 24, 24, 18, 12, 6, 6],
    );
  });

  it("works through rows of double crochet", () => {
    assert.deepStrictEqual(
      counts([
        "ch 23",
        "dc in 4th ch from hook, dc in each ch across, turn",
        { text: "ch 3 (counts as dc), dc in each st across, turn", repeat: 10 },
        "ch 1, sc across, fasten off",
      ]),
      [23, 20, 20, 20],
    );
  });
});
