import type { PatternId, Progress, ProjectId, ProjectPatternId } from "@woolywonders/core";
import type { ReactElement, ReactNode } from "react";

import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { analyzePattern, MAX_TALLY } from "@woolywonders/core";
import { cloneElement, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { PatternJson } from "#/features/patterns/services/pattern-service.ts";
import type { ProjectJson } from "#/features/projects/services/project-service.ts";

import { Button } from "#/components/button.tsx";
import { Counter } from "#/components/counter.tsx";
import { EmptyState } from "#/components/empty-state.tsx";
import { Icon } from "#/components/icon.tsx";
import { Progress as Fil } from "#/components/progress.tsx";
import { MyNotes } from "#/features/patterns/components/my-notes.tsx";
import { patternQueryOptions } from "#/features/patterns/hooks/use-pattern.ts";
import { patternFileUrl } from "#/features/patterns/services/pattern-service.ts";
import { projectQueryOptions, withProgress } from "#/features/projects/hooks/use-project.ts";
import {
  isGone,
  pending,
  queueProgress,
  sendProgress,
} from "#/features/projects/lib/progress-outbox.ts";
import {
  advance,
  fraction,
  FRESH,
  goBack,
  isAtStart,
  locate,
  makeSaver,
  stepsOf,
  tallied,
} from "#/features/projects/lib/progress.ts";
import { Swatch } from "#/features/stash/components/add-skeins-dialog.tsx";
import { colorwayChoicesQueryOptions } from "#/features/stash/hooks/use-skein.ts";

import { ProjectNotFoundPage } from "./projects-page.tsx";
import styles from "./projects.module.css";

type Item = ProjectJson["patterns"][number];
// What Focus mode follows: a Pattern, with its Progress and its Colorway choices.
type Followable = Pick<Item, "patternId" | "patternName" | "progress" | "yarns">;
// Where the Progress is saved: a Pattern of a Project. None for a draft.
interface Place {
  project: ProjectJson;
  id: ProjectPatternId;
}

// Keeps the screen on while the Pattern is followed, where the browser can. The lock is lost
// whenever the page is hidden, so it is asked for again when it shows.
const useWakeLock = () => {
  useEffect(() => {
    if (!("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | undefined;
    let left = false;
    const acquire = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        lock = await navigator.wakeLock.request("screen");
        if (left) await lock.release();
      } catch {
        // Refused, e.g. on a low battery: the screen sleeps as usual.
      }
    };
    const onShow = () => void acquire();
    onShow();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      left = true;
      document.removeEventListener("visibilitychange", onShow);
      void lock?.release();
    };
  }, []);
};

interface FocusModeProps {
  projectId: ProjectId;
  projectPatternId: ProjectPatternId;
}

/** Focus mode: one Pattern of a Project followed one Step at a time. */
export const FocusMode = ({ projectId, projectPatternId }: FocusModeProps) => {
  const { data: project } = useSuspenseQuery(projectQueryOptions(projectId));
  const item = project.patterns.find((each) => each.id === projectPatternId);
  if (!item) return <ProjectNotFoundPage />;
  if (item.patternKind === "pdf")
    return (
      <NotFollowed
        item={item}
        back={<Link to="/projects/$projectId" params={{ projectId: project.id }} />}
      />
    );
  // Progress starts over from what is saved when another Pattern is followed.
  return <Followed key={item.id} item={item} place={{ project, id: item.id }} />;
};

/** Focus mode on a Pattern alone, as a draft: its Progress starts fresh and is not saved. */
export const DraftFocusMode = ({ patternId }: { patternId: PatternId }) => {
  const { data: pattern } = useSuspenseQuery(patternQueryOptions(patternId));
  const item = { patternId, patternName: pattern.name, progress: FRESH, yarns: [] };
  const back = <Link to="/patterns/$patternId" params={{ patternId }} />;
  if (pattern.kind === "pdf") return <NotFollowed item={item} back={back} />;
  return <Followed item={item} />;
};

// A PDF Pattern reached by its address: it has no Steps to follow, so its PDF is offered.
const NotFollowed = ({ item, back }: { item: Followable; back: ReactElement }) => {
  const { t } = useTranslation();
  return (
    <div className={styles.focus}>
      <main className={styles.focusEnd}>
        <EmptyState
          title={t("projects.focus.noSteps.pdfTitle")}
          mood="thinking"
          mascotLabel={t("projects.focus.noSteps.mascot")}
          action={
            <span className={styles.focusEndActions}>
              <Button
                variant="accent"
                size="lg"
                render={
                  <a
                    href={patternFileUrl(item.patternId)}
                    target="_blank"
                    rel="noopener"
                    aria-label={t("patterns.pdf.openNamed", { name: item.patternName })}
                  />
                }
                nativeButton={false}
              >
                {t("projects.detail.openPdf")}
              </Button>
              <Button variant="night" size="lg" render={back} nativeButton={false}>
                {t("projects.focus.done.back")}
              </Button>
            </span>
          }
        >
          {t("projects.focus.noSteps.pdfText")}
        </EmptyState>
      </main>
    </div>
  );
};

const Followed = ({ item, place }: { item: Followable; place?: Place }) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data: pattern } = useSuspenseQuery(patternQueryOptions(item.patternId));
  const { data: colorways } = useQuery({
    ...colorwayChoicesQueryOptions,
    enabled: item.yarns.length > 0,
  });
  // Shown at once and kept on the device, synced behind: the server only ever gets the latest.
  const [progress, setProgress] = useState(item.progress);
  const [saving, setSaving] = useState<"ok" | "later" | "gone">("ok");
  const [saver] = useState(() =>
    makeSaver(
      async () => {
        if (!place) return;
        const saved = await sendProgress(place.id);
        if (!saved) return;
        queryClient.setQueryData(projectQueryOptions(place.project.id).queryKey, (cached) =>
          withProgress(cached, { projectPatternId: place.id, progress: saved }),
        );
      },
      (error) => {
        const gone = isGone(error);
        setSaving(error === undefined ? "ok" : gone ? "gone" : "later");
        return !gone;
      },
    ),
  );
  useWakeLock();

  // What the server kept, after a save or a sync on reconnect, may be a later change from
  // another device: it is shown, unless a change made here still waits to be sent.
  const [kept, setKept] = useState(item.progress);
  if (kept !== item.progress) {
    setKept(item.progress);
    if (!pending().some(({ projectPatternId }) => projectPatternId === place?.id)) {
      setProgress(item.progress);
    }
  }

  const steps = stepsOf(pattern.lines);
  const here = locate(steps, progress);
  const step = here && steps[here.index];

  const change = (next: Progress) => {
    if (next === progress) return;
    setProgress(next);
    // A draft only keeps its Progress on screen.
    if (!place) return;
    queueProgress({ id: place.project.id, projectPatternId: place.id, progress: next });
    queryClient.setQueryData(projectQueryOptions(place.project.id).queryKey, (cached) =>
      withProgress(cached, { projectPatternId: place.id, progress: next }),
    );
    saver.push(next);
  };

  // Nothing waits for the delay once the screen is hidden or left.
  const drafting = !place;
  useEffect(() => {
    if (drafting) return;
    const onHide = () => {
      if (document.visibilityState === "hidden") void saver.flush();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      void saver.flush().then(() => queryClient.invalidateQueries({ queryKey: ["projects"] }));
    };
  }, [saver, queryClient, drafting]);

  // Space or → next, ← previous, + and − the tally. Typing in a field is left alone, and
  // Space on a button presses that button.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("input, textarea, select")) return;
      const pressesControl = event.key === " " && target?.closest("button, a, summary");
      if (event.key === "ArrowRight" || (event.key === " " && !pressesControl)) {
        event.preventDefault();
        change(advance(steps, progress));
      } else if (event.key === "ArrowLeft") change(goBack(steps, progress));
      else if (event.key === "+" || event.key === "=") change(tallied(progress, 1));
      else if (event.key === "-") change(tallied(progress, -1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const project = place?.project;
  const back = project ? (
    <Link to="/projects/$projectId" params={{ projectId: project.id }} />
  ) : (
    <Link to="/patterns/$patternId" params={{ patternId: pattern.id }} />
  );
  const frame = (body: ReactNode) => (
    <div className={styles.focus}>
      <header className={styles.focusBar}>
        {cloneElement(
          back,
          {
            className: styles.focusBack,
            "aria-label": project
              ? t("projects.focus.back", project)
              : t("projects.focus.draft.back", { name: item.patternName }),
          },
          <Icon name="chevron-left" size={20} />,
          <span>{project ? project.name : t("projects.focus.draft.label")}</span>,
        )}
        <h1 className={styles.focusTitle}>{item.patternName}</h1>
      </header>
      {!project && <p className={styles.focusNote}>{t("projects.focus.draft.note")}</p>}
      {saving === "later" && (
        <output className={styles.focusNote}>{t("projects.focus.saveLater")}</output>
      )}
      {saving === "gone" && (
        <p className={styles.focusNote} role="alert">
          {t("projects.focus.saveGone")}
          <Button variant="night" size="sm" onClick={() => window.location.reload()}>
            {t("projects.focus.reload")}
          </Button>
        </p>
      )}
      {body}
    </div>
  );

  if (!here || !step)
    return frame(
      <main className={styles.focusEnd}>
        <EmptyState
          title={t("projects.focus.noSteps.title")}
          mood="thinking"
          mascotLabel={t("projects.focus.noSteps.mascot")}
          action={
            <Button
              variant="accent"
              render={<Link to="/patterns/$patternId" params={{ patternId: pattern.id }} />}
              nativeButton={false}
            >
              {t("projects.focus.noSteps.action")}
            </Button>
          }
        >
          {t("projects.focus.noSteps.text")}
        </EmptyState>
      </main>,
    );

  if (progress.done) {
    const next = project?.patterns.find(
      (each) => each.id !== place?.id && each.patternKind === "written" && !each.progress.done,
    );
    return frame(
      <main className={styles.focusEnd}>
        <EmptyState
          title={t("projects.focus.done.title", { name: item.patternName })}
          mood="joy"
          mascotLabel={t("projects.focus.done.mascot")}
          action={
            <span className={styles.focusEndActions}>
              {project && next && (
                <Button
                  variant="accent"
                  size="lg"
                  icon="play"
                  render={
                    <Link
                      to="/projects/$projectId/focus/$projectPatternId"
                      params={{ projectId: project.id, projectPatternId: next.id }}
                    />
                  }
                  nativeButton={false}
                >
                  {t("projects.detail.followNamed", { name: next.patternName })}
                </Button>
              )}
              <Button
                variant={next ? "night" : "accent"}
                size="lg"
                render={back}
                nativeButton={false}
              >
                {t(project ? "projects.focus.done.back" : "projects.focus.draft.done.back")}
              </Button>
              <Button variant="night" onClick={() => change(goBack(steps, progress))}>
                {t("projects.detail.reopen")}
              </Button>
            </span>
          }
        >
          {t(project ? "projects.focus.done.text" : "projects.focus.draft.done.text")}
        </EmptyState>
      </main>,
    );
  }

  // Stitch counts are worked out, never typed: here after the Repeat being worked, where the
  // editor shows them after the last one.
  // ponytail: analyses the whole Pattern again on each Repeat; fine up to the 1000-line limit.
  const source = analysisSource(pattern);
  const whole = analyzePattern(source).lines[step.line];
  const sofar = analyzePattern({
    ...source,
    lines: source.lines.with(step.line, {
      kind: "step",
      id: step.id,
      text: step.text,
      repeat: here.repeat,
    }),
  }).lines[step.line];
  const label = whole?.kind === "step" ? whole.label : null;
  const worked = sofar?.kind === "step" ? sofar : undefined;
  const yarn = pattern.yarns.find((each) => each.label === worked?.yarn);
  const colorwayId = item.yarns.find((choice) => choice.patternYarnId === yarn?.id)?.colorwayId;
  const colorway = colorways?.find((each) => each.colorway.id === colorwayId)?.colorway;

  const isLastRepeat = here.repeat === step.repeat;
  const isLastStep = here.index === steps.length - 1;
  // The last Step of a piece that is not the Section's last: next comes its first Step again.
  const isNextPiece = isLastRepeat && here.index === step.last && here.piece < step.pieces;
  const text = (each: { text: string }) => each.text.trim() || t("projects.focus.emptyStep");

  return frame(
    <>
      <div className={styles.focusBody}>
        <main className={styles.stage}>
          <Fil
            night
            value={fraction(steps, progress)}
            {...(step.section && {
              label:
                step.pieces > 1
                  ? t("projects.focus.piece", {
                      section: step.section,
                      piece: here.piece,
                      pieces: step.pieces,
                    })
                  : step.section,
            })}
            valueText={t("projects.focus.step", { step: here.index + 1, steps: steps.length })}
          />
          <ol className={styles.peeks} aria-label={t("projects.focus.before")}>
            {steps.slice(Math.max(0, here.index - 2), here.index).map((each, index, shown) => (
              <li key={each.id} data-far={index < shown.length - 1 || undefined}>
                {text(each)}
              </li>
            ))}
          </ol>
          <div className={styles.current} aria-live="polite" aria-atomic="true">
            {/* Keyed so that each Step, and each Repeat, arrives afresh. */}
            <p key={`${step.id}-${here.repeat}`} className={styles.instruction}>
              {text(step)}
            </p>
            <ul className={styles.facts}>
              {label && (
                <li>
                  {t(`patterns.labels.${label.kind}`, { from: label.from + here.repeat - 1 })}
                </li>
              )}
              {worked && worked.errors.length > 0 ? (
                <li className={styles.unsure}>
                  <Icon name="warning" size={16} />
                  {t("projects.focus.hasErrors")}
                </li>
              ) : (
                worked &&
                worked.count !== null && (
                  <li className={styles.count}>
                    {t("patterns.editor.count", { count: worked.count })}
                  </li>
                )
              )}
              {yarn && (
                <li className={styles.inUse}>
                  {colorway && <Swatch colorway={colorway} />}
                  {t("projects.focus.yarn", yarn)}
                  {colorway && ` · ${colorway.name}`}
                </li>
              )}
            </ul>
          </div>
          <ol className={styles.peeks} aria-label={t("projects.focus.after")}>
            {steps.slice(here.index + 1, here.index + 4).map((each, index) => (
              <li key={each.id} data-far={index > 0 || undefined}>
                {text(each)}
              </li>
            ))}
          </ol>
        </main>
        <aside className={styles.focusAside}>
          <MyNotes patternId={pattern.id} />
        </aside>
      </div>

      <footer className={styles.controls}>
        {step.repeat > 1 && (
          <output className={styles.repeat}>
            <span>{t("projects.focus.repeat")}</span>
            <b>{here.repeat}</b>
            <span>{t("projects.focus.repeatOf", { repeats: step.repeat })}</span>
          </output>
        )}
        <div className={styles.moves}>
          <Button
            variant="night"
            size="lg"
            icon="chevron-left"
            aria-label={t("projects.focus.previous")}
            disabled={isAtStart(here)}
            onClick={() => change(goBack(steps, progress))}
          />
          <Button
            variant="accent"
            size="lg"
            iconEnd={isLastRepeat && isLastStep && !isNextPiece ? "check" : "chevron-right"}
            className={styles.next}
            onClick={() => change(advance(steps, progress))}
          >
            {t(
              !isLastRepeat
                ? "projects.focus.nextRepeat"
                : isNextPiece
                  ? "projects.focus.nextPiece"
                  : isLastStep
                    ? "projects.focus.finish"
                    : "projects.focus.nextStep",
            )}
          </Button>
        </div>
        {/* The free tally counts whatever the crafter likes and keeps its value from one Step
            to the next, until it is reset. */}
        <div className={styles.tally}>
          <span>{t("projects.focus.tally")}</span>
          <Counter
            size="lg"
            label={t("projects.focus.tally")}
            value={progress.tally}
            max={MAX_TALLY}
            onValueChange={(tally) => change({ ...progress, tally })}
          />
          <Button
            variant="night"
            icon="reset"
            aria-label={t("projects.focus.tallyReset")}
            disabled={progress.tally === 0}
            onClick={() => change({ ...progress, tally: 0 })}
          />
        </div>
        <p className={styles.keys}>{t("projects.focus.keys")}</p>
      </footer>
    </>,
  );
};

// What `analyzePattern` reads: the Pattern with its Pattern Yarns as labels.
const analysisSource = (pattern: PatternJson) => ({
  lines: pattern.lines,
  aliases: pattern.aliases,
  yarns: pattern.yarns.map((yarn) => yarn.label),
});
