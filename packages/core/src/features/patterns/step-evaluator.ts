import type { StepError } from "./step-grammar.ts";
import type { Group, Item, ParsedStep, Placement, Stitch } from "./step-parser.ts";

import { isPlainChain } from "./step-parser.ts";

/** How many item evaluations one Step may still take, its Repeats included. */
export interface Budget {
  evaluations: number;
}

export const newBudget = (): Budget => ({ evaluations: 1_000_000 });

/** What a Step works into. */
export interface Pool {
  readonly left: number;
  /** The stitches are the chains of a foundation chain, which `ch from hook` counts off. */
  readonly isFoundation: boolean;
}

interface Tally {
  /** Stitches of the previous Step not yet worked into; ignored unless `checked`. */
  left: number;
  /** False when there is nothing to work into: a piece is starting. */
  readonly checked: boolean;
  readonly ontoFoundation: boolean;
  worked: number;
  made: number;
  readonly budget: Budget;
  /** The error to stop with once the budget runs out. */
  readonly tooLarge: StepError;
}

type Rest = Extract<Placement, { readonly kind: "rest" }>;

const take = (tally: Tally, needs: number, item: Item): StepError | null => {
  if (tally.checked && needs > tally.left) {
    const { start, end } = item;
    return { code: "too-many-stitches", needs, left: tally.left, start, end };
  }
  tally.left -= needs;
  tally.worked += needs;
  return null;
};

/** Hands `work` the stitches a `rest` placement covers, keeping back those it leaves. */
const workRest = (
  tally: Tally,
  item: Item,
  { leaving }: Rest,
  work: (available: number) => StepError | null,
): StepError | null => {
  const { start, end } = item;
  if (!tally.checked) return { code: "nothing-to-work-into", start, end };
  if (leaving > tally.left) {
    return { code: "too-many-stitches", needs: leaving, left: tally.left, start, end };
  }
  tally.left -= leaving;
  const problem = work(tally.left);
  tally.left += leaving;
  return problem;
};

/** Puts `makes` stitches into each place of a placement that names its places. */
const place = (
  tally: Tally,
  item: Item,
  placement: Exclude<Placement, Rest>,
  makes: number,
): StepError | null => {
  const places = placement.kind === "next" ? placement.count : 1;
  const needs =
    placement.kind === "next"
      ? placement.count
      : placement.kind === "ch-from-hook" && tally.ontoFoundation
        ? placement.ordinal
        : 0;
  const skipped = placement.kind === "ch-from-hook" && placement.skippedCount ? 1 : 0;
  tally.made += places * makes + skipped;
  return take(tally, needs, item);
};

const workStitch = (tally: Tally, stitch: Stitch): StepError | null => {
  const { placement, count, works, makes } = stitch;
  if (placement === null) {
    tally.made += count * makes;
    return take(tally, count * works, stitch);
  }
  if (placement.kind !== "rest") return place(tally, stitch, placement, count * makes);
  return workRest(tally, stitch, placement, (available) => {
    if (available % works !== 0) {
      return { code: "uneven-repeat", left: available, start: stitch.start, end: stitch.end };
    }
    tally.made += (available / works) * count * makes;
    return take(tally, available, stitch);
  });
};

/** What a group put into a place makes there. */
const makesOf = (items: ReadonlyArray<Item>): number =>
  items.reduce(
    (sum, item) =>
      item.kind === "stitch"
        ? sum + item.count * item.makes
        : item.kind === "group"
          ? sum + item.times * makesOf(item.items)
          : sum,
    0,
  );

const workGroup = (tally: Tally, group: Group): StepError | null => {
  const { placement, start, end } = group;
  if (placement === null) {
    for (let pass = 0; pass < group.times; pass++) {
      const problem = workItems(tally, group.items);
      if (problem !== null) return problem;
    }
    return null;
  }
  if (placement.kind !== "rest") return place(tally, group, placement, makesOf(group.items));
  if (placement.each) {
    return workRest(tally, group, placement, (available) => {
      tally.made += available * makesOf(group.items);
      return take(tally, available, group);
    });
  }
  return workRest(tally, group, placement, (available) => {
    while (tally.left > 0) {
      const before = tally.left;
      const problem = workItems(tally, group.items);
      if (problem !== null) {
        // A pass that runs out of stitches means the group does not divide what was there.
        return problem.code === "too-many-stitches"
          ? { code: "uneven-repeat", left: available, start, end }
          : problem;
      }
      if (tally.left === before) return { code: "repeat-works-nothing", start, end };
    }
    return null;
  });
};

function workItems(tally: Tally, items: ReadonlyArray<Item>): StepError | null {
  for (const item of items) {
    if (--tally.budget.evaluations < 0) return tally.tooLarge;
    const problem =
      item.kind === "stitch"
        ? workStitch(tally, item)
        : item.kind === "group"
          ? workGroup(tally, item)
          : null;
    if (problem !== null) return problem;
  }
  return null;
}

export interface Evaluation {
  /** The Step's Stitch count. */
  readonly count: number;
  /** What the next Step works into; null when it has nothing to work into. */
  readonly leaves: Pool | null;
}

/**
 * Works a Step without parse errors once, into the `pool` the previous Step left; null when
 * nothing came before. Returns the error that stopped it, if any.
 */
export const evaluateStep = (
  step: ParsedStep,
  pool: Pool | null,
  budget: Budget,
): Evaluation | StepError => {
  const into = step.startsPiece ? null : pool;
  const first = step.items.find((item) => item.kind === "stitch" || item.kind === "group");
  const firstChain =
    into === null && !step.startsPiece && first !== undefined && isPlainChain(first)
      ? first.count
      : null;
  if (!step.worksStitches) {
    // With nothing to work into, the chain is a foundation chain; otherwise the Step works
    // nothing (`ch 1, turn`) and leaves the stitches as they are.
    const leaves = firstChain === null ? into : { left: firstChain, isFoundation: true };
    return { count: leaves?.left ?? 0, leaves: step.fastensOff ? null : leaves };
  }

  // A first chain worked from the hook is a foundation chain; any other is a turning chain on
  // work picked up from elsewhere.
  const founded = step.worksFromHook ? firstChain : null;
  const tooLarge: StepError = { code: "too-large", ...step.span };
  const tally: Tally = {
    left: founded ?? into?.left ?? 0,
    checked: founded !== null || into !== null,
    ontoFoundation: founded !== null || (into?.isFoundation ?? false),
    worked: 0,
    made: 0,
    budget,
    tooLarge,
  };
  const problem = workItems(tally, step.items);
  if (problem !== null) return problem;
  // After `fasten off`, what is left unworked stays on the piece and the next Step starts another.
  const unworked = tally.checked ? tally.left : 0;
  const count = step.fastensOff ? tally.made + unworked : tally.made;
  if (!Number.isSafeInteger(count)) return tooLarge;
  if (step.fastensOff) return { count, leaves: null };
  if (unworked > 0) return { code: "stitches-left", left: unworked, ...step.span };
  // A piece that has no stitches yet is still to be started.
  const started = tally.checked || tally.made > 0;
  return { count, leaves: started ? { left: count, isFoundation: false } : null };
};

/** What an Alias's definition works and makes, against an unlimited pool. */
export const measure = (
  definition: ParsedStep,
): { readonly works: number; readonly makes: number } | StepError => {
  const tooLarge: StepError = { code: "too-large", ...definition.span };
  const tally: Tally = {
    left: Number.POSITIVE_INFINITY,
    checked: true,
    ontoFoundation: false,
    worked: 0,
    made: 0,
    budget: newBudget(),
    tooLarge,
  };
  const problem = workItems(tally, definition.items);
  if (problem !== null) return problem;
  const sound = Number.isSafeInteger(tally.worked) && Number.isSafeInteger(tally.made);
  return sound ? { works: tally.worked, makes: tally.made } : tooLarge;
};
