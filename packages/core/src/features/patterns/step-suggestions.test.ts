import { assert, describe, it } from "vitest";

import type { AliasSource, PatternSource } from "./step-grammar.ts";

import { analyzePattern } from "./step-grammar.ts";
import { suggestNextSteps } from "./step-suggestions.ts";

type Line = string | { readonly section: string };

const source = (
  lines: ReadonlyArray<Line>,
  aliases: ReadonlyArray<AliasSource>,
): PatternSource => ({
  lines: lines.map((line) =>
    typeof line === "string"
      ? { kind: "step", text: line, repeat: 1 }
      : { kind: "section", title: line.section },
  ),
  aliases,
  yarns: [],
});

/** The suggestions after the lines, each checked against the engine. */
const suggest = (lines: ReadonlyArray<Line>, aliases: ReadonlyArray<AliasSource> = []) => {
  const pattern = source(lines, aliases);
  const suggestions = suggestNextSteps(pattern, lines.length);
  assert.isAtMost(suggestions.length, 4);
  for (const { text, count } of suggestions) {
    const step = analyzePattern(source([...lines, text], aliases)).lines.at(-1)!;
    assert.deepStrictEqual(step.kind === "step" && [step.errors, step.count], [[], count], text);
  }
  return suggestions;
};

const texts = (...args: Parameters<typeof suggest>) => suggest(...args).map((s) => s.text);
const kinds = (...args: Parameters<typeof suggest>) => suggest(...args).map((s) => s.kind);

const BALL = [
  "6 sc in MR",
  "(inc) x 6",
  "(1 sc, inc) x 6",
  "(2 sc, inc) x 6",
  "(3 sc, inc) x 6",
  "30 sc",
  "(3 sc, dec) x 6",
  "(2 sc, dec) x 6",
  "(1 sc, dec) x 6",
  "(dec) x 6",
  "fasten off",
];

describe("suggestNextSteps", () => {
  it("walks a ball from the ring to fastening off", () => {
    BALL.slice(1).forEach((next, at) => assert.include(texts(BALL.slice(0, at + 1)), next));
  });

  it("ranks by the routine", () => {
    assert.deepStrictEqual(suggest(["6 sc in MR"]), [
      { text: "(inc) x 6", count: 12, kind: "increase", repeatsPrevious: false },
      { text: "6 sc", count: 6, kind: "even", repeatsPrevious: false },
    ]);
    assert.deepStrictEqual(texts(BALL.slice(0, 2)), ["(1 sc, inc) x 6", "12 sc"]);
    assert.deepStrictEqual(texts(BALL.slice(0, 3)), [
      "(2 sc, inc) x 6",
      "(1 sc, inc, 1 sc) x 6",
      "18 sc",
      "(1 sc, dec) x 6",
    ]);
    assert.deepStrictEqual(texts(BALL.slice(0, 5)), [
      "(4 sc, inc) x 6",
      "(2 sc, inc, 2 sc) x 6",
      "30 sc",
      "(3 sc, dec) x 6",
    ]);
    assert.deepStrictEqual(texts(BALL.slice(0, 7)), ["(2 sc, dec) x 6", "24 sc"]);
    assert.deepStrictEqual(texts(BALL.slice(0, 9)), ["(dec) x 6", "12 sc"]);
    assert.deepStrictEqual(texts(BALL.slice(0, 10)), ["fasten off", "(dec) x 3"]);
    assert.deepStrictEqual(kinds(BALL.slice(0, 10)), ["fasten-off", "decrease"]);
    assert.deepStrictEqual(texts(["5 sc in MR", "(inc) x 5", "(dec) x 5"]), ["fasten off"]);
  });

  it("offers a straight round again as a Repeat, then shaping either way", () => {
    assert.deepStrictEqual(suggest(BALL.slice(0, 6)), [
      { text: "30 sc", count: 30, kind: "even", repeatsPrevious: true },
      { text: "(3 sc, dec) x 6", count: 24, kind: "decrease", repeatsPrevious: false },
      { text: "(4 sc, inc) x 6", count: 36, kind: "increase", repeatsPrevious: false },
      { text: "(2 sc, inc, 2 sc) x 6", count: 36, kind: "increase", repeatsPrevious: false },
    ]);
    assert.deepStrictEqual(texts(["6 sc in MR", "6 sc"]), ["6 sc", "(inc) x 6"]);
    assert.deepStrictEqual(texts(["6 sc in MR", "(inc) x 6", "12 sc"]), [
      "12 sc",
      "(dec) x 6",
      "(1 sc, inc) x 6",
    ]);
    // Nothing above says how many times to shape.
    assert.deepStrictEqual(texts(["ch 10", "10 sc"]), ["10 sc"]);
  });

  it("follows the Pattern's notation", () => {
    assert.deepStrictEqual(texts(["sc 6 in MR", "[inc] x6", "[sc 1, inc] x6"]), [
      "[sc 2, inc] x6",
      "[sc 1, inc, sc 1] x6",
      "sc 18",
      "[sc 1, dec] x6",
    ]);
    assert.deepStrictEqual(
      texts(["6hdc in MR", "(inc)×6", "(hdc,inc)×6", "(2hdc,inc)×6", "(2hdc,sc2tog)×6"]),
      ["(hdc,sc2tog)×6", "18hdc"],
    );
    assert.deepStrictEqual(texts(["6 sc in MR", "(inc) 6 times", "sc in each st around"]), [
      "sc in each st around",
      "(dec) 6 times",
      "(1 sc, inc) 6 times",
    ]);
    assert.deepStrictEqual(texts(["6 sc in MR", "sc around", "(inc) x 6"]), [
      "(1 sc, inc) x 6",
      "sc around",
    ]);
    const aliases = [
      { name: "invdec", works: 2, makes: 1 },
      { name: "v", definition: "2 sc in next st" },
    ];
    assert.deepStrictEqual(
      texts(["6 sc in MR", "(v) x 6", "(1 sc, v) x 6", "(1 sc, invdec) x 6"], aliases),
      ["(invdec) x 6", "12 sc"],
    );
    // Earlier Sections say how when the current one does not yet.
    assert.deepStrictEqual(texts(["sc 6 in MR", "[inc] x6", { section: "Arm" }, "sc 5 in MR"]), [
      "[inc] x5",
      "sc 5",
    ]);
  });

  it("offers staggered increases and keeps an alternation going", () => {
    const start = ["6 sc in MR", "(inc) x 6", "(1 sc, inc) x 6", "(1 sc, inc, 1 sc) x 6"];
    assert.deepStrictEqual(texts(start), ["(3 sc, inc) x 6", "24 sc", "(1 sc, dec, 1 sc) x 6"]);
    assert.deepStrictEqual(texts([...start, "(3 sc, inc) x 6"]).slice(0, 2), [
      "(2 sc, inc, 2 sc) x 6",
      "(4 sc, inc) x 6",
    ]);
  });

  it("mirrors the Section's increases when decreasing", () => {
    const up = [
      "6 sc in MR",
      "(inc) x 6",
      "(1 sc, inc) x 6",
      "(1 sc, inc, 1 sc) x 6",
      "(3 sc, inc) x 6",
    ];
    assert.include(texts([...up, "30 sc"]), "(3 sc, dec) x 6");
    assert.deepStrictEqual(texts([...up, "30 sc", "(3 sc, dec) x 6"]), [
      "(1 sc, dec, 1 sc) x 6",
      "24 sc",
    ]);
    assert.deepStrictEqual(texts([...up, "30 sc", "(3 sc, dec) x 6", "(1 sc, dec, 1 sc) x 6"]), [
      "(1 sc, dec) x 6",
      "18 sc",
    ]);
  });

  it("suggests nothing after what it does not recognise", () => {
    for (const previous of [
      "(1 sc, inc) x 6, join",
      "(1 sc BLO, inc) x 6",
      "(1 sc, 1 hdc, inc) x 6",
      "(1 sc, inc, dec) x 4",
      "(2 inc) x 6",
      "12 sc BLO",
      "sc to last st, sc",
      "(1 sc, inc) around",
      "(1 sc, inc) x 5",
      "nonsense",
      "",
    ]) {
      assert.deepStrictEqual(suggest(["6 sc in MR", "(inc) x 6", previous]), [], previous);
    }
    assert.deepStrictEqual(suggest(["MR, 6 sc"]), []);
    assert.deepStrictEqual(suggest(["ch 3 (counts as dc)"]), []);
  });

  it("starts afresh in each Section", () => {
    assert.deepStrictEqual(suggest([]), []);
    assert.deepStrictEqual(suggest([...BALL.slice(0, 3), { section: "Arm" }]), []);
    assert.deepStrictEqual(texts([...BALL.slice(0, 3), { section: "Arm" }, "4 sc in MR"]), [
      "(inc) x 4",
      "4 sc",
    ]);
  });

  it("ignores the line being written and those after it", () => {
    const pattern = source([...BALL.slice(0, 2), "whatever", "30 sc"], []);
    assert.deepStrictEqual(
      suggestNextSteps(pattern, 2).map((s) => s.text),
      ["(1 sc, inc) x 6", "12 sc"],
    );
    assert.deepStrictEqual(suggestNextSteps(pattern, 0), []);
    assert.deepStrictEqual(suggestNextSteps(pattern, -1), []);
  });
});
