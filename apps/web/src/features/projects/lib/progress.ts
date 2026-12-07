import type { PatternLine, Progress, StepId } from "@woolywonders/core";

import { MAX_TALLY } from "@woolywonders/core";
import { Option } from "effect";

/** A Step as Focus mode follows it. */
export interface FocusStep {
  readonly id: StepId;
  readonly text: string;
  readonly repeat: number;
  /** Its place among the Pattern's lines, where its analysis is. */
  readonly line: number;
  /** The title of its Section, if it is in one. */
  readonly section: string | null;
  /** How many times its Section is worked; 1 outside any Section. */
  readonly pieces: number;
  /** The first and last Steps of its Section, among the Steps. */
  readonly first: number;
  last: number;
}

export const stepsOf = (lines: ReadonlyArray<PatternLine>): ReadonlyArray<FocusStep> => {
  const steps: Array<FocusStep> = [];
  let section: string | null = null;
  let pieces = 1;
  let first = 0;
  lines.forEach((line, index) => {
    if (line.kind === "section") {
      section = line.title;
      pieces = line.count;
      first = steps.length;
    } else {
      const step = { id: line.id, text: line.text, repeat: line.repeat, line: index };
      steps.push({ ...step, section, pieces, first, last: first });
    }
  });
  // Each Step's Section ends where the next one starts.
  for (const step of steps) step.last = steps.findLastIndex((other) => other.first === step.first);
  return steps;
};

export const FRESH: Progress = {
  stepId: Option.none(),
  repeat: 1,
  piece: 1,
  tally: 0,
  done: false,
};

export interface Position {
  /** Among the Steps, from 0. */
  readonly index: number;
  /** Within the Step's Repeat, from 1. */
  readonly repeat: number;
  /** Within the count of the Step's Section, from 1. */
  readonly piece: number;
}

const clamp = (value: number, max: number) => Math.min(Math.max(1, value), max);

/**
 * Where Progress is among the Steps: on the first one when it has not started or its Step is
 * gone, and within the Step's Repeat and its Section's count, which an edit may have lowered.
 * Null without any Step.
 */
export const locate = (steps: ReadonlyArray<FocusStep>, progress: Progress): Position | null => {
  const stepId = Option.getOrNull(progress.stepId);
  const found = steps.findIndex((step) => step.id === stepId);
  const step = steps[Math.max(0, found)];
  if (!step) return null;
  return found === -1
    ? { index: 0, repeat: 1, piece: 1 }
    : {
        index: found,
        repeat: clamp(progress.repeat, step.repeat),
        piece: clamp(progress.piece, step.pieces),
      };
};

const at = (
  steps: ReadonlyArray<FocusStep>,
  progress: Progress,
  { index, repeat, piece }: Position,
): Progress => ({ ...progress, stepId: Option.fromNullOr(steps[index]?.id), repeat, piece });

/**
 * The next Repeat, then the next Step; past the last Step of a Section, its first again until
 * every piece is worked. Past the last one the Pattern is done.
 */
export const advance = (steps: ReadonlyArray<FocusStep>, progress: Progress): Progress => {
  const here = locate(steps, progress);
  const step = here && steps[here.index];
  if (!here || !step || progress.done) return progress;
  if (here.repeat < step.repeat) return at(steps, progress, { ...here, repeat: here.repeat + 1 });
  if (here.index < step.last)
    return at(steps, progress, { ...here, index: here.index + 1, repeat: 1 });
  if (here.piece < step.pieces)
    return at(steps, progress, { index: step.first, repeat: 1, piece: here.piece + 1 });
  if (here.index < steps.length - 1)
    return at(steps, progress, { index: here.index + 1, repeat: 1, piece: 1 });
  return { ...at(steps, progress, here), done: true };
};

/** `advance` undone: a done Pattern reopens on its last Repeat, the first Step stays put. */
export const goBack = (steps: ReadonlyArray<FocusStep>, progress: Progress): Progress => {
  const here = locate(steps, progress);
  const step = here && steps[here.index];
  if (!here || !step) return progress;
  if (progress.done) return { ...at(steps, progress, here), done: false };
  if (here.repeat > 1) return at(steps, progress, { ...here, repeat: here.repeat - 1 });
  const previous = steps[here.index - 1];
  if (here.index > step.first && previous)
    return at(steps, progress, { ...here, index: here.index - 1, repeat: previous.repeat });
  const last = steps[step.last];
  if (here.piece > 1 && last)
    return at(steps, progress, { index: step.last, repeat: last.repeat, piece: here.piece - 1 });
  return previous
    ? at(steps, progress, {
        index: here.index - 1,
        repeat: previous.repeat,
        piece: previous.pieces,
      })
    : progress;
};

/** Whether `goBack` has nowhere to go. */
export const isAtStart = (here: Position) =>
  here.index === 0 && here.repeat === 1 && here.piece === 1;

/** How much of the Pattern is worked, from 0 to 1, counting every Repeat of every piece. */
export const fraction = (steps: ReadonlyArray<FocusStep>, progress: Progress) => {
  const here = locate(steps, progress);
  const step = here && steps[here.index];
  if (progress.done) return 1;
  if (!here || !step) return 0;
  const repeats = (some: ReadonlyArray<FocusStep>) =>
    some.reduce((total, each) => total + each.repeat * each.pieces, 0);
  const piece = steps
    .slice(step.first, step.last + 1)
    .reduce((total, each) => total + each.repeat, 0);
  const before = repeats(steps.slice(0, step.first)) + (here.piece - 1) * piece;
  const within = steps
    .slice(step.first, here.index)
    .reduce((total, each) => total + each.repeat, 0);
  return (before + within + here.repeat - 1) / repeats(steps);
};

/** The free tally moved by `by`, within what the API takes. */
export const tallied = (progress: Progress, by: number): Progress => ({
  ...progress,
  tally: Math.min(MAX_TALLY, Math.max(0, progress.tally + by)),
});

const DEBOUNCE_MS = 600;
const RETRY_MS = 4000;

/**
 * Saves the latest value pushed, a moment after the last push and one request at a time. A
 * failed save is retried until it passes or a newer value replaces it; `onResult` tells each
 * outcome, and may return false to give up (the value can never be saved).
 */
export const makeSaver = <A>(
  save: (value: A) => Promise<unknown>,
  onResult: (error?: unknown) => boolean | void,
) => {
  let pending: { value: A } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let saving = false;

  const flush = async (): Promise<void> => {
    clearTimeout(timer);
    timer = undefined;
    if (saving || !pending) return;
    const sent = pending;
    pending = undefined;
    saving = true;
    try {
      await save(sent.value);
      onResult();
    } catch (error) {
      if (onResult(error) !== false) {
        pending ??= sent;
        clearTimeout(timer);
        timer = setTimeout(() => void flush(), RETRY_MS);
      }
    }
    saving = false;
    // A value pushed meanwhile whose delay already ran out.
    if (pending && timer === undefined) return flush();
  };

  return {
    push: (value: A) => {
      pending = { value };
      clearTimeout(timer);
      timer = setTimeout(() => void flush(), DEBOUNCE_MS);
    },
    /** Saves what is pending now, e.g. when leaving. */
    flush,
  };
};
