import type { PatternLine, Progress } from "@woolywonders/core";

import { MAX_TALLY, SectionId, StepId } from "@woolywonders/core";
import { Option } from "effect";

import {
  advance,
  fraction,
  FRESH,
  goBack,
  locate,
  makeSaver,
  stepsOf,
  tallied,
} from "./progress.ts";

const uuid = (n: number) => `019a1200-0000-7000-8000-00000000000${n}`;
const step = (n: number, repeat = 1): PatternLine => ({
  kind: "step",
  id: StepId.make(uuid(n)),
  text: `step ${n}`,
  repeat,
});
// Step 1, then under "Body" Step 2 worked 3 times and Step 3.
const steps = stepsOf([
  step(1),
  { kind: "section", id: SectionId.make(uuid(9)), title: "Body", count: 1, images: [] },
  step(2, 3),
  step(3),
]);
const on = (n: number, repeat = 1, rest: Partial<Progress> = {}): Progress => ({
  ...FRESH,
  stepId: Option.some(StepId.make(uuid(n))),
  repeat,
  ...rest,
});

test("Steps keep their Section and their place among the lines", () => {
  expect(steps.map(({ section, line }) => [section, line])).toEqual([
    [null, 0],
    ["Body", 2],
    ["Body", 3],
  ]);
});

test("Progress not started, or on a Step that is gone, is on the first Step", () => {
  expect(locate(steps, FRESH)).toEqual({ index: 0, repeat: 1, piece: 1 });
  expect(locate(steps, on(8, 2))).toEqual({ index: 0, repeat: 1, piece: 1 });
  expect(locate([], FRESH)).toBeNull();
});

test("a Repeat beyond the Step's own is clamped to it", () => {
  expect(locate(steps, on(2, 7))).toEqual({ index: 1, repeat: 3, piece: 1 });
  expect(advance(steps, on(2, 7))).toEqual(on(3));
});

test("advancing works each Repeat, then the next Step, then marks the Pattern done", () => {
  const path = [FRESH];
  for (let i = 0; i < 6; i++) path.push(advance(steps, path.at(-1)!));
  expect(path.slice(1)).toEqual([
    on(2, 1),
    on(2, 2),
    on(2, 3),
    on(3),
    on(3, 1, { done: true }),
    on(3, 1, { done: true }),
  ]);
});

test("going back undoes advancing, down to the first Step", () => {
  expect(goBack(steps, on(3, 1, { done: true }))).toEqual(on(3));
  expect(goBack(steps, on(3))).toEqual(on(2, 3));
  expect(goBack(steps, on(2, 2))).toEqual(on(2, 1));
  expect(goBack(steps, on(2, 1))).toEqual(on(1));
  expect(goBack(steps, on(1))).toEqual(on(1));
  expect(goBack(steps, FRESH)).toEqual(FRESH);
});

test("a Section is worked once per piece, its Steps over again", () => {
  // Step 1, then "Legs" × 2: Step 2 worked twice, then Step 3; then "Arms": Step 4.
  const legs = stepsOf([
    step(1),
    { kind: "section", id: SectionId.make(uuid(8)), title: "Legs", count: 2, images: [] },
    step(2, 2),
    step(3),
    { kind: "section", id: SectionId.make(uuid(9)), title: "Arms", count: 1, images: [] },
    step(4),
  ]);
  const path = [FRESH];
  for (let i = 0; i < 8; i++) path.push(advance(legs, path.at(-1)!));
  const piece = (n: number, repeat: number, of: number) => on(n, repeat, { piece: of });
  const forward = [
    FRESH,
    piece(2, 1, 1),
    piece(2, 2, 1),
    piece(3, 1, 1),
    piece(2, 1, 2),
    piece(2, 2, 2),
    piece(3, 1, 2),
    piece(4, 1, 1),
    on(4, 1, { done: true }),
  ];
  expect(path).toEqual(forward);
  // Every Repeat of every piece counts: 1 + 2 × 3 + 1 = 8.
  expect(forward.map((progress) => fraction(legs, progress))).toEqual([
    0,
    1 / 8,
    2 / 8,
    3 / 8,
    4 / 8,
    5 / 8,
    6 / 8,
    7 / 8,
    1,
  ]);
  // Going back walks the same path backwards.
  for (let i = forward.length - 1; i > 1; i--) {
    expect(goBack(legs, forward[i])).toEqual(forward[i - 1]);
  }
  expect(goBack(legs, piece(2, 1, 1))).toEqual(on(1));
  // A count lowered by an edit clamps the piece.
  expect(locate(legs, piece(3, 1, 5))).toEqual({ index: 2, repeat: 1, piece: 2 });
});

test("without any Step nothing moves", () => {
  expect(advance([], FRESH)).toEqual(FRESH);
  expect(goBack([], FRESH)).toEqual(FRESH);
  expect(fraction([], FRESH)).toBe(0);
});

test("the fraction worked counts every Repeat", () => {
  expect(fraction(steps, FRESH)).toBe(0);
  expect(fraction(steps, on(2, 3))).toBe(3 / 5);
  expect(fraction(steps, on(1, 1, { done: true }))).toBe(1);
});

test("the tally keeps the Step and stays within bounds", () => {
  expect(tallied(on(2, 2), 1)).toEqual(on(2, 2, { tally: 1 }));
  expect(tallied(FRESH, -1).tally).toBe(0);
  expect(tallied({ ...FRESH, tally: MAX_TALLY }, 1).tally).toBe(MAX_TALLY);
});

describe("makeSaver", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  test("saves the latest value once, a moment after the last push", async () => {
    const saved: Array<number> = [];
    const saver = makeSaver(
      async (value: number) => void saved.push(value),
      () => {},
    );
    saver.push(1);
    saver.push(2);
    expect(saved).toEqual([]);
    await vi.runAllTimersAsync();
    expect(saved).toEqual([2]);
  });

  test("retries a failed save, unless a newer value replaced it", async () => {
    const calls: Array<number> = [];
    const results: Array<boolean> = [];
    let online = false;
    const saver = makeSaver(
      async (value: number) => {
        calls.push(value);
        if (!online) throw new Error("offline");
      },
      (error) => void results.push(error === undefined),
    );
    saver.push(1);
    await saver.flush();
    expect(results).toEqual([false]);
    saver.push(2);
    online = true;
    await vi.runAllTimersAsync();
    expect(calls).toEqual([1, 2]);
    expect(results).toEqual([false, true]);
  });

  test("gives up when told the value can never be saved", async () => {
    const calls: Array<number> = [];
    const saver = makeSaver(
      async (value: number) => {
        calls.push(value);
        throw new Error("gone");
      },
      () => false,
    );
    saver.push(1);
    await vi.runAllTimersAsync();
    expect(calls).toEqual([1]);
  });
});
