import type { StepLabel } from "@woolywonders/core";

import { Link } from "@tanstack/react-router";
import { analyzePattern } from "@woolywonders/core";
import { Option } from "effect";
import { useTranslation } from "react-i18next";

import type { PatternJson } from "#/features/patterns/services/pattern-service.ts";

import { Icon } from "#/components/icon.tsx";
import { Tag } from "#/components/tag.tsx";
import { patternFileUrl } from "#/features/patterns/services/pattern-service.ts";
import { FollowPattern } from "#/features/projects/components/follow-pattern.tsx";

import { MyNotes } from "./my-notes.tsx";
import styles from "./patterns.module.css";
import { Resources } from "./resources.tsx";
import { SectionImages } from "./step-list.tsx";

/** The PDF of a PDF Pattern, in the browser's own viewer. */
export const PatternPdf = ({ pattern }: { pattern: Pick<PatternJson, "id" | "name"> }) => {
  const { t } = useTranslation();
  return (
    <section className={styles.resources} aria-labelledby="pattern-pdf">
      <h2 id="pattern-pdf" className={styles.heading}>
        {t("patterns.pdf.title")}
      </h2>
      <p className={styles.hint}>{t("patterns.pdf.hint")}</p>
      {/* Always there: most phones do not show a PDF inside a page. */}
      <p className={styles.hint}>
        <a href={patternFileUrl(pattern.id)} target="_blank" rel="noopener">
          {t("patterns.pdf.open")}
        </a>
      </p>
      {/* The browser's own viewer. */}
      <object
        className={styles.pdf}
        data={patternFileUrl(pattern.id)}
        type="application/pdf"
        aria-label={t("patterns.pdf.frame", pattern)}
      />
    </section>
  );
};

/**
 * A Shared Pattern as its viewer reads it: everything its owner sees and nothing to change,
 * but the viewer's own My notes. Followed like any Pattern, in the viewer's own Projects.
 */
export const PatternView = ({ pattern }: { pattern: PatternJson }) => {
  const { t } = useTranslation();
  const { id, yarns, aliases, lines } = pattern;
  const analysis = analyzePattern({ lines, aliases, yarns: yarns.map((yarn) => yarn.label) });
  const labelOf = (label: StepLabel | null) => {
    if (label === null) return "";
    return label.from === label.to
      ? t(`patterns.labels.${label.kind}`, { ...label })
      : t(`patterns.labels.${label.kind}Range`, { ...label });
  };

  return (
    <div className={styles.editor}>
      <div className={styles.bar}>
        <Link to="/patterns" className={styles.back}>
          <Icon name="chevron-left" size={20} />
          {t("patterns.editor.back")}
        </Link>
        <Tag tone="patterns">{t("patterns.shared.withYou")}</Tag>
        {/* A PDF Pattern is read, not followed. */}
        {pattern.kind !== "pdf" && <FollowPattern pattern={pattern} />}
      </div>

      <h2 className={styles.heading}>{pattern.name}</h2>
      {Option.isSome(pattern.authorNotes) && (
        <section className={styles.resources} aria-labelledby="pattern-author-notes">
          <h3 id="pattern-author-notes" className={styles.hint}>
            {t("patterns.editor.authorNotes")}
          </h3>
          <p className={styles.text}>{pattern.authorNotes.value}</p>
        </section>
      )}
      <MyNotes key={id} patternId={id} />

      {pattern.kind === "pdf" ? (
        <PatternPdf pattern={pattern} />
      ) : (
        <>
          {yarns.length > 0 && (
            <section className={styles.resources} aria-labelledby="pattern-yarns">
              <h2 id="pattern-yarns" className={styles.heading}>
                {t("patterns.yarns.title")}
              </h2>
              <ul className={styles.text}>
                {yarns.map((yarn) => (
                  <li key={yarn.id}>
                    <b>{yarn.label}</b> · {t(`directory.weights.${yarn.weight}`)} ·{" "}
                    {Option.match(yarn.color, {
                      onNone: () => t("patterns.yarns.noColor"),
                      onSome: (family) => t(`directory.colorFamilies.${family}`),
                    })}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {aliases.length > 0 && (
            <section className={styles.resources} aria-labelledby="pattern-aliases">
              <h2 id="pattern-aliases" className={styles.heading}>
                {t("patterns.aliases.title")}
              </h2>
              <ul className={styles.text}>
                {aliases.map((alias) => (
                  <li key={alias.name}>
                    <b>{alias.name}</b> ·{" "}
                    {"definition" in alias
                      ? alias.definition
                      : t("patterns.aliases.result", { ...alias })}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className={styles.steps} aria-labelledby="pattern-steps">
            <h2 id="pattern-steps" className={styles.heading}>
              {t("patterns.editor.steps")}
            </h2>
            <ol className={styles.lines}>
              {lines.map((line, index) => {
                if (line.kind === "section")
                  return (
                    <li key={line.id} className={styles.section}>
                      <span className={styles.sectionInput}>{line.title}</span>
                      <span
                        className={styles.repeat}
                        title={t("patterns.editor.sectionCountTitle")}
                      >
                        {line.count > 1 && `× ${line.count}`}
                      </span>
                      <SectionImages patternId={id} section={line} resources={pattern.resources} />
                    </li>
                  );
                const result = analysis.lines[index];
                const step = result?.kind === "step" ? result : undefined;
                return (
                  <li key={line.id} className={styles.step}>
                    <span className={styles.label}>{labelOf(step?.label ?? null)}</span>
                    <span className={styles.stepInput}>{line.text}</span>
                    <span className={styles.repeat} title={t("patterns.editor.repeatTitle")}>
                      {line.repeat > 1 && `× ${line.repeat}`}
                    </span>
                    {step && step.count !== null && step.errors.length === 0 ? (
                      <span className={styles.chip} title={t("patterns.editor.countTitle")}>
                        {t("patterns.editor.count", { count: step.count })}
                      </span>
                    ) : (
                      <span
                        className={styles.chipUnknown}
                        title={t("patterns.editor.countUnknown")}
                      >
                        ?
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>
        </>
      )}
      <Resources pattern={pattern} readOnly />
    </div>
  );
};
