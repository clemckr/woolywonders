// Real patterns, transcribed into the Step grammar, with Stitch counts verified by hand.
// The expectations come from the patterns and from the contract in step-grammar.ts, never
// from running the engine.
import { assert, describe, expect, it } from "vitest";

import type { AliasSource, SectionSource, StepAnalysis, StepSource } from "./step-grammar.ts";

import { analyzePattern } from "./step-grammar.ts";

/** A Step as the pattern states it: its text, its Repeat, the Stitch count and the label. */
type Row = readonly [text: string, repeat: number, count: number, label: string | null];

interface Transcription {
  readonly aliases?: ReadonlyArray<AliasSource>;
  readonly yarns?: ReadonlyArray<string>;
  /** A string is a Section title. */
  readonly lines: ReadonlyArray<Row | string>;
}

const analyze = (pattern: Transcription): ReadonlyArray<StepAnalysis> =>
  analyzePattern({
    lines: pattern.lines.map((line): SectionSource | StepSource =>
      typeof line === "string"
        ? { kind: "section", title: line }
        : { kind: "step", text: line[0], repeat: line[1] },
    ),
    aliases: pattern.aliases ?? [],
    yarns: pattern.yarns ?? [],
  }).lines.filter((line): line is StepAnalysis => line.kind === "step");

const rowsOf = (pattern: Transcription): ReadonlyArray<Row> =>
  pattern.lines.filter((line): line is Row => typeof line !== "string");

const showLabel = (label: StepAnalysis["label"]): string | null =>
  label === null
    ? null
    : label.from === label.to
      ? `${label.kind} ${label.from}`
      : `${label.kind} ${label.from}-${label.to}`;

/**
 * The Steps that are not valid, or do not leave the stated Stitch count, or do not take the
 * stated label: what the pattern states next to what the analysis found.
 */
const mismatches = (pattern: Transcription): ReadonlyArray<unknown> => {
  const steps = analyze(pattern);
  return rowsOf(pattern).flatMap(([text, , count, label], index) => {
    const step = steps[index];
    const found = {
      errors: step?.errors,
      count: step?.count,
      label: showLabel(step?.label ?? null),
    };
    return found.errors?.length === 0 && found.count === count && found.label === label
      ? []
      : [{ text, stated: { count, label }, found }];
  });
};

/** The analysis of `text` worked after the Steps of `pattern`. */
const workAfter = (pattern: Transcription, text: string, repeat = 1): StepAnalysis => {
  const step = analyze({ ...pattern, lines: [...pattern.lines, [text, repeat, 0, null]] }).at(-1);
  assert(step !== undefined);
  return step;
};

const span = (text: string, part: string): { readonly start: number; readonly end: number } => {
  const start = text.indexOf(part);
  assert(start !== -1, `"${part}" is not in "${text}"`);
  return { start, end: start + part.length };
};

const whole = (text: string) => ({ start: 0, end: text.length });

describe("1. amigurumi ball, sc in a continuous spiral", () => {
  const ball: Transcription = {
    lines: [
      ["6 sc in MR", 1, 6, "round 1"],
      ["2 sc in each st around", 1, 12, "round 2"],
      // *Sc in next st, 2 sc in next st; rep from * around.
      ["(sc in next st, 2 sc in next st) around", 1, 18, "round 3"],
      ["(sc in next 2 sts, inc in next st) around", 1, 24, "round 4"],
      ["(sc 3, inc) x 6", 1, 30, "round 5"],
      ["[sc in next 4 sts, inc] 6 times", 1, 36, "round 6"],
      // Rnds 7-12
      ["sc in each st around", 6, 36, "round 7-12"],
      ["(sc in next 4 sts, sc2tog) around", 1, 30, "round 13"],
      ["(sc in next 3 sts, sc2tog) around", 1, 24, "round 14"],
      ["(sc 2, dec) x 6", 1, 18, "round 15"],
      ["(sc, dec) x 6", 1, 12, "round 16"],
      ["sc2tog around, fasten off", 1, 6, "round 17"],
    ],
  };

  it("counts every round", () => {
    expect(mismatches(ball)).toEqual([]);
  });

  // The Jimmy Beans ball: 42 stitches at its widest, so the decreases repeat 7 times, not 6.
  const jimmyBeansTop: ReadonlyArray<Row> = [
    ["6 sc in MR", 1, 6, "round 1"],
    ["2 sc in each st around", 1, 12, "round 2"],
    ["(sc, inc) around", 1, 18, "round 3"],
    ["(sc 2, inc) around", 1, 24, "round 4"],
    ["(sc 3, inc) around", 1, 30, "round 5"],
    ["(sc 4, inc) around", 1, 36, "round 6"],
    ["(sc 5, inc) around", 1, 42, "round 7"],
    ["sc in each st around", 3, 42, "round 8-10"],
  ];

  it("ends the Jimmy Beans ball on 7 stitches, not the 5 its page claims", () => {
    expect(
      mismatches({
        lines: [
          ...jimmyBeansTop,
          ["(sc in next 4 sts, dec) around", 1, 35, "round 11"], // 42 / 6 = 7 repeats of 5
          ["(sc in next 3 sts, dec) around", 1, 28, "round 12"],
          ["(sc in next 2 sts, dec) around", 1, 21, "round 13"],
          ["(sc in next st, dec) around", 1, 14, "round 14"],
          ["dec around", 1, 7, "round 15"],
        ],
      }),
    ).toEqual([]);
  });

  it("flags a decrease round repeated 6 times over 42 stitches", () => {
    const text = "(sc in next 4 sts, dec) x 6"; // works 36 of 42
    const step = workAfter({ lines: jimmyBeansTop }, text);
    expect(step.errors).toEqual([{ code: "stitches-left", left: 6, ...whole(text) }]);
    expect(step.count).toBeNull();
  });
});

describe("2. flat circle in dc, joined rounds", () => {
  const firstRounds: ReadonlyArray<Row> = [
    ["ch 3 (counts as dc), 11 dc in ring, join", 1, 12, "round 1"],
    // Ch 3, dc in same st as join, 2 dc in each st around; join. (1 + 1 + 11 x 2)
    ["ch 3 (counts as dc), dc in same st, 2 dc in each st around, join", 1, 24, "round 2"],
  ];

  it("counts every round", () => {
    expect(
      mismatches({
        lines: [
          ...firstRounds,
          // *2 dc in next st, dc in next st; rep from * 10 more times: 11 workings (3 + 11 x 3)
          [
            "ch 3 (counts as dc), dc in same st, dc in next st, (2 dc in next st, dc in next st) x 11, join",
            1,
            36,
            "round 3",
          ],
          [
            "ch 3 (counts as dc), dc in same st, dc in next 2 sts, (2 dc in next st, dc in next 2 sts) around, join",
            1,
            48,
            "round 4",
          ],
          [
            "ch 3 (counts as dc), dc in same st, dc in next 3 sts, (2 dc in next st, dc in next 3 sts) around, join, fasten off",
            1,
            60,
            "round 5",
          ],
        ],
      }),
    ).toEqual([]);
  });

  it("flags 'rep from * 10 times' read as 10 workings in all", () => {
    const text =
      "ch 3 (counts as dc), dc in same st, dc in next st, (2 dc in next st, dc in next st) x 10, join";
    const step = workAfter({ lines: firstRounds }, text); // works 1 + 1 + 20 of 24
    expect(step.errors).toEqual([{ code: "stitches-left", left: 2, ...whole(text) }]);
    expect(step.count).toBeNull();
  });

  it("counts the variant whose starting chain does not count", () => {
    expect(
      mismatches({
        lines: [
          ["ch 2, 12 dc in ring, join", 1, 12, "round 1"],
          ["ch 2, 2 dc in each st around, join", 1, 24, "round 2"],
        ],
      }),
    ).toEqual([]);
  });
});

describe("3. classic granny square", () => {
  // Join new color with sl st in any ch-2 sp. Ch 3 (counts as dc), 2 dc in same sp, ...
  const corner = "(3 dc, ch 2, 3 dc) in next ch-2 sp";
  const side = "3 dc in next ch-1 sp, ch 1";
  const granny: Transcription = {
    yarns: ["A", "B", "C", "D"],
    // Every round is fastened off, so the next one is worked into spaces, unchecked.
    lines: [
      ["ch 4", 1, 4, null],
      [
        "ch 3 (counts as dc), 2 dc in ring, ch 2, (3 dc in ring, ch 2) x 3, join, fasten off",
        1,
        12, // 3 + 3 x 3
        "round 1",
      ],
      [
        `change to B, ch 3 (counts as dc) in same sp, 2 dc in same sp, ch 1, (${corner}, ch 1) x 3, 3 dc in ch-2 sp, ch 2, join, fasten off`,
        1,
        24, // 3 + 3 x 6 + 3
        "round 2",
      ],
      [
        `change to C, ch 3 (counts as dc) in same sp, 2 dc in same sp, ch 1, (${side}, ${corner}, ch 1) x 3, ${side}, 3 dc in ch-2 sp, ch 2, join, fasten off`,
        1,
        36, // 3 + 3 x 9 + 3 + 3
        "round 3",
      ],
      [
        `change to D, ch 3 (counts as dc) in same sp, 2 dc in same sp, ch 1, ((${side}) x 2, ${corner}, ch 1) x 3, (${side}) x 2, 3 dc in ch-2 sp, ch 2, join, fasten off`,
        1,
        48, // 3 + 3 x 12 + 6 + 3
        "round 4",
      ],
    ],
  };

  it("counts every round", () => {
    expect(mismatches(granny)).toEqual([]);
  });

  it("changes yarn every round", () => {
    expect(analyze(granny).map((step) => step.yarn)).toEqual(["A", "A", "B", "C", "D"]);
  });

  it("counts a one-colour round, whose skipped 3-dc groups are written", () => {
    expect(
      mismatches({
        lines: [
          ["ch 4", 1, 4, null],
          [
            "ch 3 (counts as dc), 2 dc in ring, ch 2, (3 dc in ring, ch 2) x 3, join",
            1,
            12,
            "round 1",
          ],
          // Skips 4 x 3 = 12, makes 3 + 3 x 6 + 3.
          [
            `ch 3 (counts as dc) in same sp, 2 dc in same sp, ch 1, sk 3, (${corner}, ch 1, sk 3) x 3, 3 dc in ch-2 sp, ch 2, join`,
            1,
            24,
            "round 2",
          ],
        ],
      }),
    ).toEqual([]);
  });

  it("flags a one-colour round that does not say what it skips", () => {
    const text = `ch 3 (counts as dc) in same sp, 2 dc in same sp, ch 1, (${corner}, ch 1) x 3, 3 dc in ch-2 sp, ch 2, join`;
    const step = workAfter(
      {
        lines: [
          ["ch 4", 1, 4, null],
          [
            "ch 3 (counts as dc), 2 dc in ring, ch 2, (3 dc in ring, ch 2) x 3, join",
            1,
            12,
            "round 1",
          ],
        ],
      },
      text,
    );
    expect(step.errors).toEqual([{ code: "stitches-left", left: 12, ...whole(text) }]);
  });
});

describe("4. plain sc dishcloth in rows", () => {
  it("counts every row", () => {
    expect(
      mismatches({
        lines: [
          ["ch 21", 1, 21, null],
          // Sc in 2nd ch from hook and in each ch across.
          ["sc in 2nd ch from hook, sc in each ch across", 1, 20, "row 1"],
          // Rows 2-20
          ["ch 1, turn, sc in each st across", 19, 20, "row 2-20"],
        ],
      }),
    ).toEqual([]);
  });

  it("counts the rows written with 'Ch 1, turn.' on a line of its own", () => {
    expect(
      mismatches({
        lines: [
          ["ch 21", 1, 21, null],
          ["sc in 2nd ch from hook, sc in each ch across", 1, 20, "row 1"],
          ["ch 1, turn", 1, 20, null],
          ["sc in each st across", 1, 20, "row 2"],
          ["ch 1, turn", 1, 20, null],
          ["sc in each st across", 1, 20, "row 3"],
        ],
      }),
    ).toEqual([]);
  });
});

describe("5a. ribbed hdc rows, turning chain counts", () => {
  const ribRow =
    "ch 2 (counts as hdc), (hdc BLO in next st, hdc FLO in next st) to last 2 sts, hdc BLO in next st, hdc in last st, turn";

  it("counts every row", () => {
    expect(
      mismatches({
        lines: [
          ["ch 24", 1, 24, null],
          // Works 3 + 21 = 24, makes 2 + 21.
          [
            "hdc in 3rd ch from hook (skipped chs count as hdc), hdc in each ch across, turn",
            1,
            23,
            "row 1",
          ],
          [ribRow, 10, 23, "row 2-11"], // 1 + 10 x 2 + 1 + 1
          [`${ribRow}, fasten off`, 1, 23, "row 12"],
        ],
      }),
    ).toEqual([]);
  });

  it("leaves the skipped chains out of the count when written 'in 3rd ch from hook'", () => {
    expect(
      mismatches({
        lines: [
          ["ch 24", 1, 24, null],
          ["hdc in 3rd ch from hook, hdc in each ch across, turn", 1, 22, "row 1"], // 1 + 21
        ],
      }),
    ).toEqual([]);
  });
});

describe("5b. plain dc rows, turning chain counts", () => {
  const start: Transcription = {
    lines: [
      ["ch 23", 1, 23, null],
      // Dc in 4th ch from hook (skipped 3 chs count as dc) and in each ch across.
      // Works 4 + 19 = 23, makes 2 + 19.
      ["dc in 4th ch from hook (skipped chs count as dc), dc in each ch across", 1, 21, "row 1"],
    ],
  };

  it("counts every row", () => {
    expect(
      mismatches({
        ...start,
        // Ch 3 (counts as dc), turn; sk first st, ...: the counting chain already takes the first st.
        lines: [
          ...start.lines,
          ["ch 3 (counts as dc), turn, dc in each st across", 9, 21, "row 2-10"],
        ],
      }),
    ).toEqual([]);
  });

  it("counts the row written with its last stitch apart", () => {
    expect(
      mismatches({
        ...start,
        lines: [
          ...start.lines,
          ["ch 3 (counts as dc), turn, dc in each st to last st, dc in last st", 9, 21, "row 2-10"],
        ],
      }),
    ).toEqual([]);
  });

  it("flags 'dc in each st across, dc in top of turning chain'", () => {
    const text = "ch 3 (counts as dc), turn, dc in each st across, dc in last st";
    const step = workAfter(start, text);
    expect(step.errors).toEqual([
      { code: "too-many-stitches", needs: 1, left: 0, ...span(text, "dc in last st") },
    ]);
    expect(step.count).toBeNull();
  });
});

describe("6a. shell stitch rows", () => {
  const shell: Transcription = {
    aliases: [{ name: "shell", definition: "5 dc in next st" }],
    lines: [
      ["ch 26", 1, 26, null],
      [
        "sc in 2nd ch from hook, (sk next 2 sts, 5 dc in next st, sk next 2 sts, sc in next st) across, turn",
        1,
        25, // 1 + 4 x 6
        "row 1",
      ],
    ],
  };
  // rep from * to last 3 sts, written out: the last repeat stops after its sc.
  const halfShellRow =
    "ch 3 (counts as dc), 2 dc in same st, (sk 2, sc in next st, sk 2, shell) x 3, sk 2, sc in next st, sk 2, 3 dc in last st, turn";
  const shellRow = "ch 1, sc in first st, (sk 2, shell, sk 2, sc in next st) across, turn";

  it("counts every row", () => {
    expect(
      mismatches({
        ...shell,
        lines: [
          ...shell.lines,
          [halfShellRow, 1, 25, "row 2"], // 3 + 3 x 6 + 1 + 3, working 1 + 18 + 6
          [shellRow, 1, 25, "row 3"], // 1 + 4 x 6
          [halfShellRow, 1, 25, "row 4"],
          [shellRow, 1, 25, "row 5"],
        ],
      }),
    ).toEqual([]);
  });

  it("works out the shell Alias from its definition", () => {
    expect(analyzePattern({ lines: [], aliases: shell.aliases ?? [], yarns: [] }).aliases).toEqual([
      { works: 1, makes: 5, nameError: null, errors: [] },
    ]);
  });

  it("flags 'rep from * to last 3 sts' when whole repeats cannot leave 3", () => {
    const group = "(sk 2, sc in next st, sk 2, shell) to last 3 sts";
    const text = `ch 3 (counts as dc), 2 dc in same st, ${group}, sk 2, 3 dc in last st, turn`;
    const step = workAfter(shell, text); // 24 left, 3 repeats work 18, the 4th needs 6 of 3
    expect(step.errors[0]).toMatchObject({ code: "uneven-repeat", ...span(text, group) });
    expect(step.count).toBeNull();
  });
});

describe("6b. V-stitch rows", () => {
  const aliases: ReadonlyArray<AliasSource> = [
    { name: "V-st", definition: "(dc, ch 1, dc) in next st" },
  ];

  it("counts every row", () => {
    expect(
      mismatches({
        aliases,
        lines: [
          ["ch 25", 1, 25, null],
          // Works 5 + 6 x 3 + 2 = 25, makes 2 + 1 + 6 x 2 + 1.
          [
            "V-st in 5th ch from hook (skipped chs count as dc), (sk 2, V-st in next st) to last 2 sts, sk, dc in last st",
            1,
            16,
            "row 1",
          ],
          // V-st in ch-1 sp of each V-st across, dc in top of tch. (1 + 7 x 2 + 1)
          [
            "ch 3 (counts as dc), turn, (V-st in next ch-1 sp, sk 2) to last st, dc in last st",
            7,
            16,
            "row 2-8",
          ],
        ],
      }),
    ).toEqual([]);
  });

  it("works out the V-st Alias from its definition", () => {
    expect(analyzePattern({ lines: [], aliases, yarns: [] }).aliases).toEqual([
      { works: 1, makes: 2, nameError: null, errors: [] },
    ]);
  });

  it("leaves the skipped chains out of the count when written 'in 5th ch from hook'", () => {
    expect(
      mismatches({
        aliases,
        lines: [
          ["ch 25", 1, 25, null],
          // Works 5 + 6 x 3 + 2 = 25, makes 2 + 6 x 2 + 1.
          [
            "V-st in 5th ch from hook, (sk 2, V-st in next st) to last 2 sts, sk, dc in last st, turn",
            1,
            15,
            "row 1",
          ],
        ],
      }),
    ).toEqual([]);
  });
});

describe("7. ripple in dc", () => {
  const ripple = "dc in next 3 sts, dc3tog, dc in next 3 sts, 3 dc in next st"; // works 10, makes 10
  // The last repeat ends with 2 dc instead of 3: works 9 + 1, makes 7 + 2.
  const lastRipple = "dc in next 3 sts, dc3tog, dc in next 3 sts, 2 dc in last st";
  const start: Transcription = {
    lines: [
      ["ch 33", 1, 33, null],
      // Sk 2 chs (counts as first dc), dc in next ch: works 3 + 20 + 10 = 33, makes 2 + 20 + 9.
      [
        `dc in 3rd ch from hook (skipped chs count as dc), (${ripple}) x 2, ${lastRipple}, turn`,
        1,
        31,
        "row 1",
      ],
    ],
  };
  // Works 1 + 0 + 20 + 10 = 31, makes 1 + 1 + 20 + 9.
  const row = `ch 3 (counts as dc), dc in same st, (${ripple}) x 2, ${lastRipple}, turn`;

  it("counts every row", () => {
    expect(
      mismatches({
        ...start,
        lines: [...start.lines, [row, 10, 31, "row 2-11"], [`${row}, fasten off`, 1, 31, "row 12"]],
      }),
    ).toEqual([]);
  });

  it("flags 'rep from * across' once, on the row where the count has grown", () => {
    // Row 2 works 1 + 3 x 10 and makes 2 + 30 = 32; Row 3 then has 31 left for repeats of 10.
    const text = `ch 3 (counts as dc), dc in same st, (${ripple}) across, turn`;
    const step = workAfter(start, text, 10);
    expect(step.errors).toHaveLength(1);
    expect(step.errors[0]).toMatchObject({
      code: "uneven-repeat",
      ...span(text, `(${ripple}) across`),
    });
    expect(step.count).toBeNull();
  });

  it("counts the dc2tog variant", () => {
    expect(
      mismatches({
        lines: [
          ["ch 36", 1, 36, null],
          // Each repeat works 1 + 3 + 4 + 3 + 1 = 12 and makes 2 + 3 + 2 + 3 + 2 = 12.
          [
            "(2 dc in next st, dc in next 3 sts, (dc2tog) x 2, dc in next 3 sts, 2 dc in next st) across, turn",
            1,
            36,
            "row 1",
          ],
        ],
      }),
    ).toEqual([]);
  });
});

/** The two rows that close a lobe of the heart, after the row numbered `first`. */
const lobe = (first: number): ReadonlyArray<Row> => [
  ["ch 1, sc2tog, sc in next 2 sts, sc2tog, turn", 1, 4, `row ${first + 1}`],
  ["ch 1, (sc2tog) x 2, fasten off", 1, 2, `row ${first + 2}`],
];

describe("8a. small heart, shaped in rows", () => {
  const body: ReadonlyArray<Row> = [
    ["ch 2, 2 sc in 2nd ch from hook, turn", 1, 2, "row 1"],
    ["ch 1, 2 sc in each st across, turn", 1, 4, "row 2"],
    ["ch 1, inc in first st, sc in next 2 sts, inc in last st, turn", 1, 6, "row 3"],
    ["ch 1, inc, sc in next 4 sts, inc, turn", 1, 8, "row 4"],
    ["ch 1, inc, sc in next 6 sts, inc, turn", 1, 10, "row 5"],
    ["ch 1, sc across, turn", 1, 10, "row 6"],
    ["ch 1, inc, sc in next 8 sts, inc, turn", 1, 12, "row 7"],
    ["ch 1, sc across, turn", 2, 12, "row 8-9"],
  ];
  it("counts every row, the lobes in a Section of their own", () => {
    expect(
      mismatches({
        lines: [
          ...body,
          "Lobes",
          // Ch 1, sc in next 6, leave remaining 6 sts unworked, turn.
          ["ch 1, sc in next 6 sts, turn", 1, 6, "row 1"],
          ...lobe(1),
          // Join yarn in first unworked st of R9. Ch 1, sc in same st and in next 5 sts, turn.
          ["ch 1, sc in same st, sc in next 5 sts, turn", 1, 6, "row 4"],
          ...lobe(4),
        ],
      }),
    ).toEqual([]);
  });

  it("flags the row that leaves 6 stitches unworked", () => {
    const text = "ch 1, sc in next 6 sts, turn";
    const step = workAfter({ lines: body }, text);
    expect(step.errors).toEqual([{ code: "stitches-left", left: 6, ...whole(text) }]);
    expect(step.count).toBeNull();
  });
});

describe("8b. triangle, decreasing rows", () => {
  const start: ReadonlyArray<Row> = [
    ["ch 12", 1, 12, null],
    ["sc in 2nd ch from hook, sc in each ch across", 1, 11, "row 1"],
  ];
  const decreaseRow = "ch 1, turn, sc2tog, sc in each st to last 2 sts, sc2tog";

  it("counts every row", () => {
    expect(
      mismatches({
        lines: [
          ...start,
          // Rows 2-5 leave 9, 7, 5 and 3.
          [decreaseRow, 4, 3, "row 2-5"],
          ["ch 1, turn, sc3tog, fasten off", 1, 1, "row 6"],
        ],
      }),
    ).toEqual([]);
  });

  it("flags a fifth decrease row, which needs 4 stitches of the 3 left", () => {
    const step = workAfter({ lines: start }, decreaseRow, 5);
    expect(step.errors.length).toBeGreaterThan(0);
    expect(step.count).toBeNull();
  });
});

describe("9a. amigurumi cup, colour change and BLO round", () => {
  const cup: Transcription = {
    yarns: ["A", "B"],
    lines: [
      ["6 sc in MR", 1, 6, "round 1"],
      ["inc in each st around", 1, 12, "round 2"],
      ["(sc, inc) x 6", 1, 18, "round 3"],
      ["(2 sc, inc) x 6", 1, 24, "round 4"],
      // Working in BLO, sc in each st around.
      ["sc BLO in each st around", 1, 24, "round 5"],
      // Rnds 6-8: Sc around. Change to color B in last st of Rnd 8.
      ["sc around", 2, 24, "round 6-7"],
      ["sc around, change to B", 1, 24, "round 8"],
      ["(sc FLO in next 3 sts, inc FLO) around", 1, 30, "round 9"],
      ["sc in each st around", 1, 30, "round 10"],
      ["(sc in next 3 sts, dec) around", 1, 24, "round 11"],
      // Sl st in next st. Fasten off. (1 made + 23 unworked)
      ["sl st in next st, fasten off", 1, 24, "round 12"],
    ],
  };

  it("counts every round", () => {
    expect(mismatches(cup)).toEqual([]);
  });

  it("is in yarn B from the end of round 8", () => {
    expect(
      analyze(cup)
        .map((step) => step.yarn)
        .join(" "),
    ).toBe("A A A A A A B B B B B");
  });
});

describe("9b. hdc beanie crown, joined rounds", () => {
  it("counts every round", () => {
    expect(
      mismatches({
        lines: [
          ["ch 2, 10 hdc in MR, join", 1, 10, "round 1"],
          ["ch 2, 2 hdc in each st around, join", 1, 20, "round 2"],
          ["ch 2, (hdc in next st, 2 hdc in next st) around, join", 1, 30, "round 3"],
          ["ch 2, (hdc in next 2 sts, 2 hdc in next st) around, join", 1, 40, "round 4"],
          ["ch 2, (hdc in next 3 sts, 2 hdc in next st) around, join", 1, 50, "round 5"],
          // Ch 2, hdc in same st as join and in each st around; join. (the first real stitch)
          ["ch 2, hdc in each st around, join", 10, 50, "round 6-15"],
          ["ch 1, sc in each st around, join, fasten off", 1, 50, "round 16"],
        ],
      }),
    ).toEqual([]);
  });
});

describe("10. bobble washcloth, a stitch the pattern defines", () => {
  // Bobble (dc5tog CL): five legs in the same stitch, counts as 1 st.
  const bobbleRow = "ch 1, (sc in next 2 sts, bobble in next st) across, turn";
  const offsetRow = "ch 1, (bobble in next st, sc in next 2 sts) across, turn";
  const plainRow = "ch 1, sc in each st across, turn";
  const block = [bobbleRow, plainRow, offsetRow, plainRow];
  const start: ReadonlyArray<Row> = [
    ["ch 31", 1, 31, null],
    ["sc in 2nd ch from hook, sc in each ch across, turn", 1, 30, "row 1"],
  ];

  // Rows 2-5, then Rep Rows 2-5 six more times: 28 rows, each of 30.
  const rows = Array.from({ length: 28 }, (_, index): Row => {
    const text = block[index % 4] ?? "";
    return [index === 27 ? `${text}, fasten off` : text, 1, 30, `row ${index + 2}`];
  });

  it("counts every row", () => {
    expect(
      mismatches({
        aliases: [{ name: "bobble", works: 1, makes: 1 }],
        lines: [...start, ...rows],
      }),
    ).toEqual([]);
  });

  it("takes the pattern's own name, 'dc5tog CL', as an Alias working 1 stitch", () => {
    expect(
      mismatches({
        aliases: [{ name: "dc5tog CL", works: 1, makes: 1 }],
        lines: [
          ...start,
          ["ch 1, (sc in next 2 sts, dc5tog CL in next st) across, turn", 1, 30, "row 2"],
        ],
      }),
    ).toEqual([]);
  });
});

describe("11. amigurumi legs joined into a body", () => {
  it("counts the round that joins both legs", () => {
    expect(
      mismatches({
        aliases: [{ name: "bridge", works: 0, makes: 1 }],
        lines: [
          "Right leg",
          ["MR, 6 sc in MR", 1, 6, "round 1"],
          ["inc around", 1, 12, "round 2"],
          ["sc around", 2, 12, "round 3-4"],
          ["sl st, fasten off", 1, 12, "round 5"],
          "Left leg",
          ["MR, 6 sc in MR", 1, 6, "round 1"],
          ["inc around", 1, 12, "round 2"],
          ["sc around", 2, 12, "round 3-4"],
          "Body",
          // 6 sc on left leg, ch 1, 1 sc on right leg, 11 sc around right leg, 1 sc in back
          // bump of chain, 6 sc on left leg [26]
          [
            "join Right leg, join Left leg, 6 sc, bridge, sc, 11 sc, sc in next sp, 6 sc",
            1,
            26,
            "round 1",
          ],
          ["sc around", 1, 26, "round 2"],
        ],
      }),
    ).toEqual([]);
  });
});
