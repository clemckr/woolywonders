import type { PatternAnalysis, PatternLine, StepError, StepLabel } from "@woolywonders/core";

import {
  ABBREVIATIONS,
  MAX_NOTES_LENGTH,
  MAX_PATTERN_LINES,
  MAX_TEXT_LENGTH,
} from "@woolywonders/core";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import type { Entry } from "#/features/patterns/lib/completion.ts";
import type { PatternDraft } from "#/features/patterns/lib/pattern-draft.ts";

import { Button } from "#/components/button.tsx";
import { complete, matchesOf } from "#/features/patterns/lib/completion.ts";
import {
  clampInt,
  insertLine,
  moveLine,
  newSection,
  newStep,
  yarnLabelError,
} from "#/features/patterns/lib/pattern-draft.ts";
import stash from "#/features/stash/components/stash.module.css";

import styles from "./patterns.module.css";

type Step = Extract<PatternLine, { kind: "step" }>;

// The grammar's limit on a COUNT, which a Repeat shares.
const MAX_REPEAT = 10_000;

/** A Step's or an Alias definition's errors, one translated message each. */
export const StepErrors = ({
  id,
  errors,
  text,
}: {
  id: string;
  errors: ReadonlyArray<StepError>;
  text: string;
}) => {
  const { t } = useTranslation();
  if (errors.length === 0) return null;
  return (
    <p id={id} className={styles.error}>
      {errors
        .map((error) =>
          t(`patterns.stepErrors.${error.code}`, {
            ...error,
            text: text.slice(error.start, error.end),
          }),
        )
        .join(" · ")}
    </p>
  );
};

const STITCHES = ["sc", "hdc", "dc", "tr", "sl st", "ch"];
const SHAPING = ["inc", "dec", "sc2tog", "sk"];

// What the palette offers, grouped, and everything Tab can complete: the palette first, then
// the other Abbreviations that are stitches.
const usePalette = ({ yarns, aliases }: PatternDraft, analysis: PatternAnalysis) => {
  const { t } = useTranslation();
  // Core's meanings are English; other languages translate the ones they have.
  const meanings: Readonly<Record<string, string | undefined>> = t("patterns.abbreviations", {
    returnObjects: true,
  });
  const stitches = ABBREVIATIONS.filter(({ stitch }) => stitch !== null).map(
    ({ abbreviation, meaning }): Entry => ({
      insert: abbreviation,
      meaning: meanings[abbreviation] ?? meaning,
    }),
  );
  const named = (names: ReadonlyArray<string>) =>
    names.flatMap((name) => stitches.filter(({ insert }) => insert === name));
  const groups = [
    { name: t("patterns.palette.groups.stitches"), items: named(STITCHES) },
    { name: t("patterns.palette.groups.shaping"), items: named(SHAPING) },
    {
      name: t("patterns.palette.groups.where"),
      items: [
        { insert: "in MR", meaning: t("patterns.palette.meanings.inRing"), attaches: true },
        { insert: "around", meaning: t("patterns.palette.meanings.around"), attaches: true },
        { insert: "across", meaning: t("patterns.palette.meanings.across"), attaches: true },
        { insert: "in next 2 sts", meaning: t("patterns.palette.meanings.inNext"), attaches: true },
        { insert: "in same st", meaning: t("patterns.palette.meanings.inSame"), attaches: true },
      ],
    },
    {
      name: t("patterns.palette.groups.structure"),
      items: [
        {
          insert: "() x 6",
          label: "( ) x 6",
          caretOffset: 1,
          meaning: t("patterns.palette.meanings.group"),
        },
        { insert: "turn", meaning: t("patterns.palette.meanings.turn") },
        { insert: "join", meaning: t("patterns.palette.meanings.join") },
        { insert: "fasten off", meaning: t("patterns.palette.meanings.fastenOff") },
      ],
    },
    {
      name: t("patterns.palette.groups.aliases"),
      // Only the Aliases Steps can use.
      items: aliases.flatMap((alias, index): Array<Entry> => {
        const result = analysis.aliases[index];
        if (!result || result.nameError !== null || result.works === null) return [];
        return [
          {
            insert: alias.name.trim(),
            meaning: alias.definition ?? t("patterns.aliases.result", { ...result }),
          },
        ];
      }),
    },
    {
      name: t("patterns.palette.groups.yarns"),
      items: yarns
        .filter((yarn) => yarnLabelError(yarns, yarn) === null)
        .map((yarn): Entry => ({
          insert: `change to ${yarn.label.trim()}`,
          label: yarn.label.trim(),
          meaning: t("patterns.palette.meanings.changeTo", { label: yarn.label.trim() }),
        })),
    },
  ].filter(({ items }) => items.length > 0);
  const shown = groups.flatMap(({ items }) => items);
  const entries = [...shown, ...stitches.filter((stitch) => !shown.includes(stitch))];
  return { groups, entries };
};

interface StepListProps {
  draft: PatternDraft;
  analysis: PatternAnalysis;
  onChange: (lines: ReadonlyArray<PatternLine>) => void;
}

/**
 * The Pattern's Sections and Steps: one compact row per Step, its label and Stitch count worked
 * out, and under the Step being written the palette of what it can contain.
 */
export const StepList = ({ draft, analysis, onChange }: StepListProps) => {
  const { t } = useTranslation();
  const id = useId();
  const { lines } = draft;
  const { groups, entries } = usePalette(draft, analysis);
  // The Step the palette is under.
  const [active, setActive] = useState<string>();
  const [caret, setCaret] = useState(0);
  const [explained, setExplained] = useState<Entry>();
  // The last Tab completion, so that Tab again swaps in the next match (sc, then sc2tog).
  const [completion, setCompletion] = useState<{
    id: string;
    from: { text: string; caret: number };
    matches: ReadonlyArray<Entry>;
    index: number;
    landed: number;
  }>();
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const register = (lineId: string) => (input: HTMLInputElement | null) => {
    if (input) inputs.current.set(lineId, input);
    else inputs.current.delete(lineId);
  };
  // Once React has rendered the new line or text.
  const focus = (lineId: string, at?: number) =>
    requestAnimationFrame(() => {
      const input = inputs.current.get(lineId);
      input?.focus();
      if (at !== undefined) input?.setSelectionRange(at, at);
    });

  const full = lines.length >= MAX_PATTERN_LINES;
  const edit = (line: PatternLine) =>
    onChange(lines.map((other) => (other.id === line.id ? line : other)));
  const add = (line: PatternLine, index: number) => {
    if (full) return;
    onChange(insertLine(lines, index, line));
    focus(line.id);
  };

  const put = (step: Step, entry: Entry, from = { text: step.text, caret }) => {
    const next = complete(from, entry, entries);
    edit({ ...step, text: next.text.slice(0, MAX_NOTES_LENGTH) });
    setCaret(next.caret);
    setExplained(entry);
    focus(step.id, next.caret);
    return next.caret;
  };
  // Whether Tab completed something; otherwise it moves the focus as usual.
  const onTab = (step: Step, matches: ReadonlyArray<Entry>) => {
    if (completion?.id === step.id && completion.landed === caret) {
      const index = (completion.index + 1) % completion.matches.length;
      const entry = completion.matches[index];
      if (completion.matches.length > 1 && entry) {
        setCompletion({ ...completion, index, landed: put(step, entry, completion.from) });
        return true;
      }
    }
    const [first] = matches;
    if (!first) return false;
    const from = { text: step.text, caret };
    setCompletion({ id: step.id, from, matches, index: 0, landed: put(step, first, from) });
    return true;
  };

  const labelOf = (label: StepLabel | null) => {
    if (label === null) return "";
    return label.from === label.to
      ? t(`patterns.labels.${label.kind}`, { ...label })
      : t(`patterns.labels.${label.kind}Range`, { ...label });
  };

  // Steps are named by their place among the Steps: "Step 3".
  let stepCount = 0;
  const numbers = lines.map((line) => (line.kind === "step" ? ++stepCount : 0));

  return (
    <section className={styles.steps} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className={styles.heading}>
        {t("patterns.editor.steps")}
      </h2>
      {lines.length === 0 && <p className={styles.hint}>{t("patterns.editor.noSteps")}</p>}
      <ol className={styles.lines}>
        {lines.map((line, index) => {
          const name =
            line.kind === "step"
              ? t("patterns.editor.step", { number: numbers[index] })
              : line.title.trim() || t("patterns.editor.section");
          const actions = (
            <div className={styles.actions}>
              <button
                type="button"
                aria-label={t("patterns.editor.moveUp", { line: name })}
                disabled={index === 0}
                onClick={() => onChange(moveLine(lines, index, -1))}
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={t("patterns.editor.moveDown", { line: name })}
                disabled={index === lines.length - 1}
                onClick={() => onChange(moveLine(lines, index, 1))}
              >
                ↓
              </button>
              <button
                type="button"
                aria-label={t("patterns.editor.remove", { line: name })}
                onClick={() => onChange(lines.filter((other) => other !== line))}
              >
                ×
              </button>
            </div>
          );

          if (line.kind === "section") {
            const missing = line.title.trim() === "";
            return (
              <li key={line.id} className={styles.section}>
                <input
                  ref={register(line.id)}
                  className={styles.sectionInput}
                  aria-label={t("patterns.editor.section")}
                  aria-invalid={missing}
                  aria-describedby={missing ? `${id}-${line.id}-error` : undefined}
                  placeholder={t("patterns.editor.section")}
                  maxLength={MAX_TEXT_LENGTH}
                  value={line.title}
                  onChange={(event) => edit({ ...line, title: event.target.value })}
                />
                {actions}
                {missing && (
                  <p id={`${id}-${line.id}-error`} className={styles.error}>
                    {t("patterns.editor.sectionRequired")}
                  </p>
                )}
              </li>
            );
          }

          const result = analysis.lines[index];
          const step = result?.kind === "step" ? result : undefined;
          const errors = step?.errors ?? [];
          const isActive = active === line.id;
          const matches = isActive ? matchesOf(line.text.slice(0, caret), entries) : [];
          const shown = explained ?? matches[0];
          const labelId = `${id}-${line.id}-label`;
          const errorId = `${id}-${line.id}-error`;
          return (
            <li
              key={line.id}
              className={styles.step}
              data-active={isActive || undefined}
              data-invalid={errors.length > 0 || undefined}
            >
              <span id={labelId} className={styles.label}>
                {labelOf(step?.label ?? null)}
              </span>
              <input
                ref={register(line.id)}
                className={styles.stepInput}
                aria-label={name}
                aria-invalid={errors.length > 0}
                aria-describedby={errors.length > 0 ? `${labelId} ${errorId}` : labelId}
                placeholder={t("patterns.editor.stepPlaceholder")}
                spellCheck={false}
                autoCapitalize="off"
                autoComplete="off"
                maxLength={MAX_NOTES_LENGTH}
                value={line.text}
                onFocus={(event) => {
                  setActive(line.id);
                  setCaret(event.currentTarget.selectionStart ?? 0);
                  setExplained(undefined);
                }}
                onSelect={(event) => setCaret(event.currentTarget.selectionStart ?? 0)}
                onChange={(event) => {
                  edit({ ...line, text: event.target.value });
                  setCaret(event.target.selectionStart ?? 0);
                  setExplained(undefined);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") add(newStep(), index);
                  // Escape ends the Tab cycle, so that Tab moves on.
                  if (event.key === "Escape") setCompletion(undefined);
                  if (event.key === "Tab" && !event.shiftKey && onTab(line, matches))
                    event.preventDefault();
                }}
              />
              <label className={styles.repeat} title={t("patterns.editor.repeatTitle")}>
                <span aria-hidden="true">×</span>
                <input
                  type="number"
                  aria-label={t("patterns.editor.repeat", { number: numbers[index] })}
                  min={1}
                  max={MAX_REPEAT}
                  value={line.repeat}
                  onFocus={() => setActive(line.id)}
                  // Enter moves on to a new Step below, as it does from the Step's text.
                  onKeyDown={(event) => {
                    if (event.key === "Enter") add(newStep(), index);
                  }}
                  onChange={(event) =>
                    edit({ ...line, repeat: clampInt(event.target.value, 1, MAX_REPEAT) })
                  }
                />
              </label>
              {errors.length > 0 ? (
                <span className={styles.chipError}>
                  <span aria-hidden="true">!</span>
                  <span className={stash.srOnly}>
                    {t("patterns.editor.errorCount", { count: errors.length })}
                  </span>
                </span>
              ) : step && step.count !== null ? (
                <span className={styles.chip} title={t("patterns.editor.countTitle")}>
                  {t("patterns.editor.count", { count: step.count })}
                </span>
              ) : (
                <span className={styles.chipUnknown} title={t("patterns.editor.countUnknown")}>
                  ?
                </span>
              )}
              {actions}
              <StepErrors id={errorId} errors={errors} text={line.text} />
              {isActive && (
                <div className={styles.palette}>
                  {groups.map((group) => (
                    <div key={group.name} className={styles.paletteGroup}>
                      <span className={styles.paletteName}>{group.name}</span>
                      {group.items.map((entry) => (
                        <button
                          key={entry.insert}
                          type="button"
                          className={styles.paletteItem}
                          // Keeps the focus, and the caret, in the Step.
                          onMouseDown={(event) => event.preventDefault()}
                          data-match={matches.includes(entry) || undefined}
                          data-next={matches[0] === entry || undefined}
                          data-dim={(matches.length > 0 && !matches.includes(entry)) || undefined}
                          title={entry.meaning}
                          onPointerEnter={() => setExplained(entry)}
                          onPointerLeave={(event) => {
                            if (event.pointerType === "mouse") setExplained(undefined);
                          }}
                          onFocus={() => setExplained(entry)}
                          onClick={() => put(line, entry)}
                        >
                          {entry.label ?? entry.insert}
                        </button>
                      ))}
                    </div>
                  ))}
                  {/* One line for meanings: what is hovered, focused or was just put in, else
                      the first match of what is being typed. */}
                  <p className={styles.meaning} aria-live="polite">
                    {shown ? (
                      <>
                        <strong>{shown.insert}</strong> {shown.meaning}
                      </>
                    ) : (
                      <span className={styles.muted}>{t("patterns.palette.hint")}</span>
                    )}
                  </p>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <div className={styles.toolbar}>
        <Button icon="plus" disabled={full} onClick={() => add(newStep(), lines.length - 1)}>
          {t("patterns.editor.addStep")}
        </Button>
        <Button
          variant="quiet"
          icon="plus"
          disabled={full}
          onClick={() => add(newSection(), lines.length - 1)}
        >
          {t("patterns.editor.addSection")}
        </Button>
        <span className={styles.hint}>
          {full
            ? t("patterns.editor.limit", { max: MAX_PATTERN_LINES })
            : t("patterns.editor.keysHint")}
        </span>
      </div>
    </section>
  );
};
