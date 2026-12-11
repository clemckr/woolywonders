import type { PatternAnalysis, PatternId } from "@woolywonders/core";

import { useSuspenseQuery } from "@tanstack/react-query";
import { Link, useBlocker, useNavigate } from "@tanstack/react-router";
import {
  analyzePattern,
  ColorFamily,
  MAX_NOTES_LENGTH,
  MAX_PATTERN_ALIASES,
  MAX_PATTERN_YARNS,
  MAX_TEXT_LENGTH,
  YarnWeight,
} from "@woolywonders/core";
import { Option } from "effect";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import type { AliasDraft, PatternDraft, YarnDraft } from "#/features/patterns/lib/pattern-draft.ts";
import type { PatternJson } from "#/features/patterns/services/pattern-service.ts";

import { Button } from "#/components/button.tsx";
import { ConfirmDelete } from "#/components/confirm-delete.tsx";
import { EmptyState } from "#/components/empty-state.tsx";
import { Field } from "#/components/field.tsx";
import { Icon } from "#/components/icon.tsx";
import { Tag } from "#/components/tag.tsx";
import {
  patternErrorText,
  patternQueryOptions,
  usePatternMutations,
} from "#/features/patterns/hooks/use-pattern.ts";
import {
  clampInt,
  draftOf,
  isSendable,
  newAlias,
  newYarn,
  sameDraft,
  toSource,
  toUpdate,
  yarnLabelError,
} from "#/features/patterns/lib/pattern-draft.ts";
import { FollowPattern } from "#/features/projects/components/follow-pattern.tsx";
import stash from "#/features/stash/components/stash.module.css";

import { MyNotes } from "./my-notes.tsx";
import { PatternPdf, PatternView } from "./pattern-view.tsx";
import styles from "./patterns.module.css";
import { Resources } from "./resources.tsx";
import { SharePattern } from "./share-pattern.tsx";
import { StepErrors, StepList } from "./step-list.tsx";

// The grammar's limit on how many stitches an Alias declares.
const MAX_ALIAS_COUNT = 10_000;

/**
 * The page of one Pattern: its name, notes and Resources, then the Pattern Yarns, Aliases and
 * Steps of a Written Pattern, or the PDF of a PDF Pattern. Its owner edits it; a viewer of a
 * Shared Pattern reads it.
 */
export const PatternEditor = ({ id }: { id: PatternId }) => {
  const { data: pattern } = useSuspenseQuery(patternQueryOptions(id));
  return pattern.owned ? <Editor pattern={pattern} /> : <PatternView pattern={pattern} />;
};

const EMPTY: PatternDraft = { name: "", authorNotes: "", yarns: [], aliases: [], lines: [] };

/** A new Written Pattern: nothing is created until its first save. */
export const NewPattern = () => <Editor />;

const Editor = ({ pattern }: { pattern?: PatternJson }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { create, update, remove } = usePatternMutations();
  const isPdf = pattern?.kind === "pdf";
  // A new Pattern, once created, is saved to again should moving to its page fail.
  const created = useRef<PatternId>(undefined);
  const [saved, setSaved] = useState(() => (pattern ? draftOf(pattern) : EMPTY));
  const [draft, setDraft] = useState(saved);
  const [failure, setFailure] = useState<string>();
  const dirty = !sameDraft(draft, saved);
  // Stitch counts, labels and errors are worked out from the draft, never typed or saved.
  const source = toSource(draft);
  const analysis = analyzePattern(source);

  const patch = (changes: Partial<PatternDraft>) => {
    setDraft((current) => ({ ...current, ...changes }));
    setFailure(undefined);
  };

  // ponytail: saving is explicit and online only, no autosave nor offline draft; until then
  // leaving with unsaved changes asks first. Autosave to the device when Focus mode syncs.
  useBlocker({
    shouldBlockFn: ({ current, next }) =>
      current.pathname !== next.pathname && dirty && !window.confirm(t("patterns.editor.leave")),
    enableBeforeUnload: () => dirty,
  });

  // Grammar errors never block saving (ADR 0003); only what the API would refuse does.
  const save = () => {
    if (!isSendable(draft)) return setFailure(t("patterns.editor.invalid"));
    setFailure(undefined);
    const sent = draft;
    const payload = toUpdate(sent);
    void (async () => {
      const id = pattern?.id ?? (created.current ??= (await create.mutateAsync(payload.name)).id);
      await update.mutateAsync({ id, payload });
      setSaved(sent);
      if (!pattern)
        void navigate({
          to: "/patterns/$patternId",
          params: { patternId: id },
          replace: true,
          ignoreBlocker: true,
        });
    })().catch((cause: unknown) => setFailure(patternErrorText(t, cause)));
  };
  const saving = create.isPending || update.isPending;

  return (
    <div className={styles.editor}>
      <div className={styles.bar}>
        <Link to="/patterns" className={styles.back}>
          <Icon name="chevron-left" size={20} />
          {t("patterns.editor.back")}
        </Link>
        <output className={styles.status} data-dirty={dirty || undefined}>
          {saving
            ? t("patterns.editor.saving")
            : dirty
              ? t("patterns.editor.unsaved")
              : pattern && t("patterns.editor.saved")}
        </output>
        {pattern && Option.isSome(pattern.shareToken) && (
          <Tag tone="patterns">{t("patterns.share.shared")}</Tag>
        )}
        {/* What needs the Pattern to exist waits for its first save. */}
        {pattern && (
          <>
            <ConfirmDelete
              size="md"
              label={t("patterns.delete")}
              labelNamed={t("patterns.deleteNamed", pattern)}
              confirmLabel={t("patterns.deleteConfirm")}
              confirmLabelNamed={t("patterns.deleteConfirmNamed", pattern)}
              warning={t(isPdf ? "patterns.deleteWarningPdf" : "patterns.deleteWarning")}
              disabled={remove.isPending}
              onConfirm={() =>
                remove.mutate(pattern.id, {
                  // Unsaved changes to a deleted Pattern are not worth asking about.
                  onSuccess: () => void navigate({ to: "/patterns", ignoreBlocker: true }),
                  onError: (cause) => setFailure(patternErrorText(t, cause)),
                })
              }
            />
            <SharePattern pattern={pattern} />
            {/* A PDF Pattern is read, not followed. */}
            {!isPdf && <FollowPattern pattern={pattern} />}
          </>
        )}
        <Button variant="primary" icon="check" disabled={!dirty || saving} onClick={save}>
          {t("patterns.editor.save")}
        </Button>
      </div>
      {failure && (
        <div className={styles.alert} role="alert">
          <Icon name="error" size={20} />
          {failure}
        </div>
      )}

      <Field
        label={t("patterns.editor.name")}
        maxLength={MAX_TEXT_LENGTH}
        value={draft.name}
        error={
          draft.name.trim() === "" && (pattern || dirty)
            ? t("patterns.editor.nameRequired")
            : undefined
        }
        onChange={(event) => patch({ name: event.target.value })}
      />
      <Field
        multiline
        label={t("patterns.editor.authorNotes")}
        hint={t("patterns.editor.authorNotesHint")}
        maxLength={MAX_NOTES_LENGTH}
        value={draft.authorNotes}
        onChange={(event) => patch({ authorNotes: event.target.value })}
      />
      {pattern && <MyNotes key={pattern.id} patternId={pattern.id} />}

      {pattern && isPdf ? (
        <PatternPdf pattern={pattern} />
      ) : (
        <>
          <YarnFields yarns={draft.yarns} onChange={(yarns) => patch({ yarns })} />
          <AliasFields
            aliases={draft.aliases}
            analysis={analysis.aliases}
            onChange={(aliases) => patch({ aliases })}
          />
          <StepList
            draft={draft}
            source={source}
            analysis={analysis}
            onChange={(lines) => patch({ lines })}
            pattern={pattern}
          />
        </>
      )}
      {pattern && <Resources pattern={pattern} />}
    </div>
  );
};

interface YarnFieldsProps {
  yarns: ReadonlyArray<YarnDraft>;
  onChange: (yarns: ReadonlyArray<YarnDraft>) => void;
}

const YarnFields = ({ yarns, onChange }: YarnFieldsProps) => {
  const { t } = useTranslation();
  const id = useId();
  const edit = (yarn: YarnDraft) =>
    onChange(yarns.map((other) => (other.id === yarn.id ? yarn : other)));
  return (
    <fieldset className={styles.group}>
      <legend>{t("patterns.yarns.title")}</legend>
      <p className={styles.hint}>{t("patterns.yarns.hint")}</p>
      {yarns.map((yarn, index) => {
        const problem = yarnLabelError(yarns, yarn);
        const label = yarn.label.trim() || String(index + 1);
        return (
          <div key={yarn.id} className={styles.yarn}>
            <input
              className={styles.input}
              aria-label={t("patterns.yarns.label", { number: index + 1 })}
              aria-invalid={problem !== null}
              aria-describedby={problem ? `${id}-${yarn.id}` : undefined}
              maxLength={MAX_TEXT_LENGTH}
              value={yarn.label}
              onChange={(event) => edit({ ...yarn, label: event.target.value })}
            />
            <select
              className={styles.input}
              aria-label={t("patterns.yarns.weight", { label })}
              value={yarn.weight}
              onChange={(event) => {
                const weight = YarnWeight.literals.find((each) => each === event.target.value);
                if (weight) edit({ ...yarn, weight });
              }}
            >
              {YarnWeight.literals.map((weight, number) => (
                <option key={weight} value={weight}>
                  {number} · {t(`directory.weights.${weight}`)}
                </option>
              ))}
            </select>
            <select
              className={styles.input}
              aria-label={t("patterns.yarns.color", { label })}
              value={yarn.color ?? ""}
              onChange={(event) =>
                edit({
                  ...yarn,
                  color: ColorFamily.literals.find((each) => each === event.target.value) ?? null,
                })
              }
            >
              <option value="">{t("patterns.yarns.noColor")}</option>
              {ColorFamily.literals.map((family) => (
                <option key={family} value={family}>
                  {t(`directory.colorFamilies.${family}`)}
                </option>
              ))}
            </select>
            <Button
              variant="quiet"
              size="sm"
              icon="close"
              aria-label={t("patterns.yarns.remove", { label })}
              onClick={() => onChange(yarns.filter((other) => other !== yarn))}
            />
            {problem && (
              <p id={`${id}-${yarn.id}`} className={styles.error}>
                {t(`patterns.yarns.errors.${problem}`)}
              </p>
            )}
          </div>
        );
      })}
      <div>
        <Button
          size="sm"
          icon="plus"
          disabled={yarns.length >= MAX_PATTERN_YARNS}
          onClick={() => onChange([...yarns, newYarn(yarns)])}
        >
          {t("patterns.yarns.add")}
        </Button>
      </div>
    </fieldset>
  );
};

interface AliasFieldsProps {
  aliases: ReadonlyArray<AliasDraft>;
  analysis: PatternAnalysis["aliases"];
  onChange: (aliases: ReadonlyArray<AliasDraft>) => void;
}

const AliasFields = ({ aliases, analysis, onChange }: AliasFieldsProps) => {
  const { t } = useTranslation();
  const id = useId();
  const edit = (alias: AliasDraft) =>
    onChange(aliases.map((other) => (other.key === alias.key ? alias : other)));
  return (
    <fieldset className={styles.group}>
      <legend>{t("patterns.aliases.title")}</legend>
      <p className={styles.hint}>{t("patterns.aliases.hint")}</p>
      {aliases.map((alias, index) => {
        const result = analysis[index];
        const name = alias.name.trim() || String(index + 1);
        // A name not typed yet is not worth an error.
        const nameError = alias.name.trim() === "" ? null : (result?.nameError ?? null);
        const errors = result?.errors ?? [];
        const describedBy = `${id}-${alias.key}`;
        return (
          <div key={alias.key} className={styles.alias}>
            <input
              className={styles.input}
              aria-label={t("patterns.aliases.name", { number: index + 1 })}
              aria-invalid={nameError !== null}
              aria-describedby={`${describedBy}-name`}
              placeholder={t("patterns.aliases.namePlaceholder")}
              spellCheck={false}
              maxLength={MAX_TEXT_LENGTH}
              value={alias.name}
              onChange={(event) => edit({ ...alias, name: event.target.value })}
            />
            <select
              className={styles.input}
              aria-label={t("patterns.aliases.kind", { name })}
              value={alias.definition === null ? "counts" : "definition"}
              onChange={(event) =>
                edit({ ...alias, definition: event.target.value === "counts" ? null : "" })
              }
            >
              <option value="definition">{t("patterns.aliases.byDefinition")}</option>
              <option value="counts">{t("patterns.aliases.byCounts")}</option>
            </select>
            {alias.definition === null ? (
              <div className={styles.counts}>
                {(["works", "makes"] as const).map((field) => (
                  <label key={field}>
                    {t(`patterns.aliases.${field}`)}
                    <input
                      className={styles.input}
                      type="number"
                      min={0}
                      max={MAX_ALIAS_COUNT}
                      value={alias[field]}
                      onChange={(event) =>
                        edit({
                          ...alias,
                          [field]: clampInt(event.target.value, 0, MAX_ALIAS_COUNT),
                        })
                      }
                    />
                  </label>
                ))}
              </div>
            ) : (
              <input
                className={styles.input}
                aria-label={t("patterns.aliases.definition", { name })}
                aria-invalid={errors.length > 0}
                aria-describedby={`${describedBy}-definition`}
                placeholder={t("patterns.aliases.definitionPlaceholder")}
                spellCheck={false}
                autoCapitalize="off"
                maxLength={MAX_NOTES_LENGTH}
                value={alias.definition}
                onChange={(event) => edit({ ...alias, definition: event.target.value })}
              />
            )}
            <Button
              variant="quiet"
              size="sm"
              icon="close"
              aria-label={t("patterns.aliases.remove", { name })}
              onClick={() => onChange(aliases.filter((other) => other !== alias))}
            />
            <div className={styles.feedback}>
              <p id={`${describedBy}-name`} className={styles.error}>
                {nameError && t(`patterns.aliases.nameErrors.${nameError}`)}
              </p>
              <div id={`${describedBy}-definition`}>
                <StepErrors
                  id={`${describedBy}-errors`}
                  errors={errors}
                  text={alias.definition ?? ""}
                />
                {alias.definition !== null &&
                  result &&
                  result.works !== null &&
                  result.makes !== null && (
                    <p className={styles.hint}>{t("patterns.aliases.result", { ...result })}</p>
                  )}
              </div>
            </div>
          </div>
        );
      })}
      <div>
        <Button
          size="sm"
          icon="plus"
          disabled={aliases.length >= MAX_PATTERN_ALIASES}
          onClick={() => onChange([...aliases, newAlias()])}
        >
          {t("patterns.aliases.add")}
        </Button>
      </div>
    </fieldset>
  );
};

/** Shown by the route for an id that is not a Pattern of the user's. */
export const PatternNotFoundPage = () => {
  const { t } = useTranslation();
  return (
    <EmptyState
      className={stash.none}
      title={t("patterns.notFound.title")}
      mood="oops"
      size={104}
      mascotLabel={t("directory.loadError.mascot")}
      action={
        <Button variant="primary" render={<Link to="/patterns" />} nativeButton={false}>
          {t("patterns.notFound.back")}
        </Button>
      }
    >
      {t("patterns.notFound.text")}
    </EmptyState>
  );
};
