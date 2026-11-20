import type { PatternLine } from "@woolywonders/core";

import { PatternId, PatternYarnId, SectionId, StepId } from "@woolywonders/core";
import { DateTime, Option } from "effect";

import type { PatternJson } from "#/features/patterns/services/pattern-service.ts";

import {
  clampInt,
  draftOf,
  insertLine,
  isSendable,
  moveLine,
  newStep,
  newYarn,
  toSource,
  toUpdate,
  yarnLabelError,
} from "./pattern-draft.ts";

const uuid = (n: number) => `019a1200-0000-7000-8000-00000000000${n}`;
const section = { kind: "section", id: SectionId.make(uuid(1)), title: "Body" } as const;
const lines: ReadonlyArray<PatternLine> = [
  section,
  { kind: "step", id: StepId.make(uuid(2)), text: "6 sc in MR", repeat: 1 },
  { kind: "step", id: StepId.make(uuid(3)), text: "inc around", repeat: 2 },
];
const pattern: PatternJson = {
  id: PatternId.make(uuid(0)),
  kind: "written",
  name: "Hat",
  authorNotes: Option.none(),
  yarns: [
    { id: PatternYarnId.make(uuid(4)), label: "A", weight: "medium", color: Option.some("red") },
  ],
  aliases: [
    { name: "shell", definition: "5 dc in next st" },
    { name: "bead", works: 1, makes: 1 },
  ],
  lines,
  resources: [],
  owned: true,
  shareToken: Option.none(),
  createdAt: DateTime.nowUnsafe(),
  updatedAt: DateTime.nowUnsafe(),
};
const ids = (all: ReadonlyArray<PatternLine>) => all.map((line) => line.id);

test("a Pattern goes to a draft and back to the same document", () => {
  const draft = draftOf(pattern);
  expect(draft.authorNotes).toBe("");
  expect(toUpdate(draft)).toEqual({
    name: pattern.name,
    authorNotes: pattern.authorNotes,
    yarns: pattern.yarns,
    aliases: pattern.aliases,
    lines: pattern.lines,
  });
  expect(toSource(draft)).toMatchObject({ yarns: ["A"], aliases: pattern.aliases });
});

test("saving trims names, titles and labels", () => {
  const draft = draftOf(pattern);
  const update = toUpdate({
    ...draft,
    name: " Hat ",
    authorNotes: "Soft yarn",
    yarns: [{ ...newYarn([]), label: " A " }],
    lines: [{ ...section, title: " Body " }, ...lines.slice(1)],
  });
  expect(update.name).toBe("Hat");
  expect(update.authorNotes).toEqual(Option.some("Soft yarn"));
  expect(update.yarns[0]).toMatchObject({ label: "A", color: Option.none() });
  expect(update.lines[0]).toMatchObject({ title: "Body" });
});

test("adding and moving lines keeps every id", () => {
  const added = newStep();
  const inserted = insertLine(lines, 1, added);
  expect(ids(inserted)).toEqual([uuid(1), uuid(2), added.id, uuid(3)]);
  expect(ids(moveLine(inserted, 3, -2))).toEqual([uuid(1), uuid(3), uuid(2), added.id]);
  expect(ids(moveLine(lines, 0, 1))).toEqual([uuid(2), uuid(1), uuid(3)]);
  // Off either end, nothing moves.
  expect(moveLine(lines, 0, -1)).toBe(lines);
  expect(moveLine(lines, 2, 1)).toBe(lines);
});

test("Pattern Yarn labels are required, comma-free and unique whatever their case", () => {
  const [a] = draftOf(pattern).yarns;
  const b = newYarn([a]);
  expect(b.label).toBe("B");
  expect(yarnLabelError([a, b], b)).toBeNull();
  expect(yarnLabelError([a, { ...b, label: " a " }], a)).toBe("taken");
  expect(yarnLabelError([{ ...b, label: "A, B" }], { ...b, label: "A, B" })).toBe("comma");
  expect(yarnLabelError([{ ...b, label: " " }], { ...b, label: " " })).toBe("required");
});

test("a draft the API would refuse is not sendable, but grammar errors are", () => {
  const draft = draftOf(pattern);
  expect(
    isSendable({
      ...draft,
      lines: [...lines, { kind: "step", id: StepId.make(uuid(5)), text: "nonsense", repeat: 1 }],
    }),
  ).toBe(true);
  expect(isSendable({ ...draft, name: " " })).toBe(false);
  expect(isSendable({ ...draft, lines: [{ ...section, title: "" }, ...lines.slice(1)] })).toBe(
    false,
  );
});

test("number fields are clamped to whole numbers within bounds", () => {
  expect(clampInt("12", 1, 10_000)).toBe(12);
  expect(clampInt("", 1, 10_000)).toBe(1);
  expect(clampInt("-3", 0, 10_000)).toBe(0);
  expect(clampInt("2.7", 1, 10_000)).toBe(2);
  expect(clampInt("99999", 1, 10_000)).toBe(10_000);
});
