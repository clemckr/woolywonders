import type { ProjectId, YarnChoice } from "@woolywonders/core";

import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Link, useBlocker, useNavigate } from "@tanstack/react-router";
import { MAX_PROJECT_PATTERNS, MAX_TEXT_LENGTH, ProjectPatternId } from "@woolywonders/core";
import { Array, Option } from "effect";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { PatternJson } from "#/features/patterns/services/pattern-service.ts";
import type { ProjectJson, ProjectUpdate } from "#/features/projects/services/project-service.ts";

import { Button } from "#/components/button.tsx";
import { ConfirmDelete } from "#/components/confirm-delete.tsx";
import { Field } from "#/components/field.tsx";
import { Icon } from "#/components/icon.tsx";
import { Progress } from "#/components/progress.tsx";
import { Tag } from "#/components/tag.tsx";
import { YarnWeight } from "#/components/yarn-weight.tsx";
import { MyNotes } from "#/features/patterns/components/my-notes.tsx";
import patterns from "#/features/patterns/components/patterns.module.css";
import {
  patternQueryOptions,
  patternsQueryOptions,
} from "#/features/patterns/hooks/use-pattern.ts";
import { patternFileUrl } from "#/features/patterns/services/pattern-service.ts";
import {
  projectErrorKey,
  projectQueryOptions,
  toUpdate,
  useProjectMutations,
} from "#/features/projects/hooks/use-project.ts";
import { fraction, locate, stepsOf } from "#/features/projects/lib/progress.ts";
import { Swatch } from "#/features/stash/components/add-skeins-dialog.tsx";
import stash from "#/features/stash/components/stash.module.css";
import { colorwayChoicesQueryOptions } from "#/features/stash/hooks/use-skein.ts";

import styles from "./projects.module.css";

type Item = ProjectJson["patterns"][number];

/** One Project: its name, then its Patterns in order, each with its Progress and done mark. */
// Keyed, so that another Project starts from its own name.
export const ProjectDetail = ({ id }: { id: ProjectId }) => <Loaded key={id} id={id} />;

const Loaded = ({ id }: { id: ProjectId }) => {
  const { data: project } = useSuspenseQuery(projectQueryOptions(id));
  return <Detail project={project} />;
};

/** A new Project: nothing is created until its name is saved or a Pattern is added. */
export const NewProject = () => <Detail />;

const Detail = ({ project }: { project?: ProjectJson }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // The user's Patterns, to add from.
  const { data: own } = useQuery(patternsQueryOptions);
  const { create, update, remove, progress } = useProjectMutations();
  const [name, setName] = useState(project?.name ?? "");
  // What waits for a second click: deleting the Project, or removing one of its Patterns.
  const [failure, setFailure] = useState<string>();
  const dirty = name.trim() !== "" && name.trim() !== (project?.name ?? "");
  const busy = create.isPending || update.isPending;

  useBlocker({
    shouldBlockFn: ({ current, next }) =>
      current.pathname !== next.pathname && dirty && !window.confirm(t("projects.detail.leave")),
    enableBeforeUnload: () => dirty,
  });

  const fail = (cause: unknown) => setFailure(t(`errors.${projectErrorKey(cause)}`));
  // Pattern changes are saved at once, the name with Save; Progress is kept by the Project
  // Patterns that stay. A new Project is created by its first change.
  const save = (changes: Partial<ProjectUpdate>) => {
    setFailure(undefined);
    if (project)
      return update.mutate(
        { id: project.id, payload: { ...toUpdate(project), ...changes } },
        { onError: fail },
      );
    const typed = changes.name ?? name.trim();
    create.mutate(
      {
        name: typed || t("projects.untitled"),
        patternIds: (changes.patterns ?? []).map(({ patternId }) => patternId),
        numbered: !typed,
      },
      {
        onSuccess: ({ id }) =>
          void navigate({
            to: "/projects/$projectId",
            params: { projectId: id },
            replace: true,
            ignoreBlocker: true,
          }),
        onError: fail,
      },
    );
  };
  const saveName = () => {
    if (dirty) save({ name: name.trim() });
  };
  const items = project ? toUpdate(project).patterns : [];
  const move = (index: number, by: number) => {
    const moved = items.toSpliced(index, 1);
    const item = items[index];
    if (item) save({ patterns: moved.toSpliced(index + by, 0, item) });
  };

  const full = items.length >= MAX_PROJECT_PATTERNS;
  // The one to pick up next: the first not done. A PDF Pattern is read and marked done,
  // never followed.
  const next = project?.patterns.find(
    (item) => item.patternKind === "written" && !item.progress.done,
  );

  return (
    <div className={patterns.editor}>
      <div className={patterns.bar}>
        <Link to="/projects" className={patterns.back}>
          <Icon name="chevron-left" size={20} />
          {t("projects.detail.back")}
        </Link>
        <div className={patterns.act}>
          {project && (
            <ConfirmDelete
              size="md"
              label={t("patterns.delete")}
              labelNamed={t("patterns.deleteNamed", project)}
              confirmLabel={t("patterns.deleteConfirm")}
              confirmLabelNamed={t("patterns.deleteConfirmNamed", project)}
              warning={t("projects.deleteWarning")}
              disabled={remove.isPending}
              onConfirm={() =>
                remove.mutate(project.id, {
                  onSuccess: () => void navigate({ to: "/projects", ignoreBlocker: true }),
                  onError: fail,
                })
              }
            />
          )}
          <Button variant="primary" icon="check" disabled={!dirty || busy} onClick={saveName}>
            {t("projects.detail.save")}
          </Button>
        </div>
      </div>
      {failure && (
        <div className={patterns.alert} role="alert">
          <Icon name="error" size={20} />
          {failure}
        </div>
      )}

      {/* Renamed with Save or Enter. */}
      <Field
        label={t("projects.detail.name")}
        maxLength={MAX_TEXT_LENGTH}
        value={name}
        error={project && name.trim() === "" ? t("projects.detail.nameRequired") : undefined}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") saveName();
        }}
      />

      <section className={styles.patterns} aria-labelledby="project-patterns">
        <h2 id="project-patterns" className={patterns.heading}>
          {t("projects.detail.patterns")}
        </h2>
        {!project?.patterns.length && (
          <p className={patterns.hint}>{t("projects.detail.noPatterns")}</p>
        )}
        <ol className={patterns.list}>
          {project &&
            project.patterns.map((item, index) => (
              <li key={item.id} className={styles.item}>
                <div className={styles.itemHead}>
                  <h3 className={stash.name}>
                    <Link
                      to="/patterns/$patternId"
                      params={{ patternId: item.patternId }}
                      className={patterns.link}
                    >
                      {item.patternName}
                    </Link>
                  </h3>
                  {item.progress.done && <Tag tone="success">{t("projects.detail.done")}</Tag>}
                  <div className={styles.tools}>
                    <Button
                      variant="quiet"
                      size="sm"
                      icon="move-up"
                      aria-label={t("patterns.editor.moveUp", { line: item.patternName })}
                      disabled={index === 0 || busy}
                      onClick={() => move(index, -1)}
                    />
                    <Button
                      variant="quiet"
                      size="sm"
                      icon="move-down"
                      aria-label={t("patterns.editor.moveDown", { line: item.patternName })}
                      disabled={index === items.length - 1 || busy}
                      onClick={() => move(index, 1)}
                    />
                    <ConfirmDelete
                      label={t("projects.detail.remove")}
                      labelNamed={t("projects.detail.removeNamed", { name: item.patternName })}
                      confirmLabel={t("projects.detail.removeConfirm")}
                      confirmLabelNamed={t("projects.detail.removeConfirmNamed", {
                        name: item.patternName,
                      })}
                      warning={t("projects.detail.removeWarning")}
                      disabled={busy}
                      onConfirm={() =>
                        save({ patterns: items.filter((other) => other.id !== item.id) })
                      }
                    />
                  </div>
                </div>
                <ProjectPattern
                  project={project}
                  item={item}
                  isNext={item.id === next?.id}
                  busy={busy}
                  onDone={(done) => {
                    setFailure(undefined);
                    progress.mutate(
                      {
                        id: project.id,
                        projectPatternId: item.id,
                        progress: { ...item.progress, done },
                      },
                      { onError: fail },
                    );
                  }}
                  onYarns={(yarns) =>
                    save({
                      patterns: items.map((other) =>
                        other.id === item.id ? { ...other, yarns } : other,
                      ),
                    })
                  }
                />
              </li>
            ))}
        </ol>

        {own?.length === 0 ? (
          <p className={patterns.hint}>
            {t("projects.detail.noOwnPatterns")} <Link to="/patterns">{t("patterns.new")}</Link>
          </p>
        ) : (
          <label className={styles.add}>
            <span>{t("projects.detail.add")}</span>
            {/* Picking one adds it at once; the same Pattern may be added again. */}
            <select
              className={patterns.input}
              value=""
              disabled={!own || full || busy}
              onChange={(event) => {
                const pattern = own?.find((each) => each.id === event.target.value);
                if (!pattern) return;
                const added = {
                  id: ProjectPatternId.make(crypto.randomUUID()),
                  patternId: pattern.id,
                  yarns: [],
                };
                save({ patterns: [...items, added] });
              }}
            >
              <option value="">{t("projects.detail.addPlaceholder")}</option>
              {own?.map((pattern) => (
                <option key={pattern.id} value={pattern.id}>
                  {pattern.name}
                </option>
              ))}
            </select>
            {full && (
              <span className={patterns.hint}>
                {t("projects.detail.limit", { max: MAX_PROJECT_PATTERNS })}
              </span>
            )}
          </label>
        )}
      </section>
    </div>
  );
};

interface ProjectPatternProps {
  project: ProjectJson;
  item: Item;
  /** The Pattern to pick up next gets the screen's primary action. */
  isNext: boolean;
  busy: boolean;
  onDone: (done: boolean) => void;
  onYarns: (yarns: ReadonlyArray<YarnChoice>) => void;
}

// ponytail: one request per distinct Pattern of the Project (50 at most), cached; have the
// API send the Step counts with the Project if a long Project ever loads slowly.
const ProjectPattern = ({ project, item, isNext, busy, onDone, onYarns }: ProjectPatternProps) => {
  const { t } = useTranslation();
  const { data: pattern } = useQuery(patternQueryOptions(item.patternId));
  const [open, setOpen] = useState(false);
  const { progress } = item;

  const steps = pattern ? stepsOf(pattern.lines) : [];
  const here = locate(steps, progress);
  const step = here && steps[here.index];
  const position = !pattern
    ? ""
    : progress.done
      ? t("projects.detail.done")
      : !here || !step
        ? t("projects.focus.noSteps.title")
        : Option.isNone(progress.stepId)
          ? t("projects.detail.notStarted", { count: steps.length })
          : t(step.repeat > 1 ? "projects.detail.positionRepeat" : "projects.focus.step", {
              step: here.index + 1,
              steps: steps.length,
              repeat: here.repeat,
              repeats: step.repeat,
            });
  const started = Option.isSome(progress.stepId) || progress.done;
  const more = (
    <details className={styles.more} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t("projects.detail.more")}</summary>
      {open && (
        <div className={styles.moreBody}>
          {pattern && (
            <YarnChoices pattern={pattern} chosen={item.yarns} disabled={busy} onChange={onYarns} />
          )}
          <MyNotes patternId={item.patternId} />
        </div>
      )}
    </details>
  );

  const mark = (
    <Button
      variant="quiet"
      {...(!progress.done && { icon: "check" })}
      aria-label={t(
        progress.done ? "projects.detail.reopenNamed" : "projects.detail.markDoneNamed",
        {
          name: item.patternName,
        },
      )}
      onClick={() => onDone(!progress.done)}
    >
      {t(progress.done ? "projects.detail.reopen" : "projects.detail.markDone")}
    </Button>
  );

  // No Steps, so no Progress to show or follow: its PDF opens instead, and it is marked done.
  if (item.patternKind === "pdf")
    return (
      <>
        <p className={patterns.hint}>{t("patterns.pdf.hint")}</p>
        <div className={styles.itemActions}>
          <Button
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
          {mark}
        </div>
        {more}
      </>
    );

  return (
    <>
      <Progress tone="projets" value={fraction(steps, progress)} valueText={position} />
      <div className={styles.itemActions}>
        <Button
          variant={isNext ? "primary" : "secondary"}
          icon="play"
          render={
            <Link
              to="/projects/$projectId/focus/$projectPatternId"
              params={{ projectId: project.id, projectPatternId: item.id }}
            />
          }
          nativeButton={false}
          aria-label={t(started ? "projects.detail.resumeNamed" : "projects.detail.followNamed", {
            name: item.patternName,
          })}
        >
          {t(started ? "projects.detail.resume" : "projects.detail.follow")}
        </Button>
        {mark}
      </div>
      {more}
    </>
  );
};

interface YarnChoicesProps {
  pattern: PatternJson;
  chosen: ReadonlyArray<YarnChoice>;
  disabled: boolean;
  onChange: (yarns: ReadonlyArray<YarnChoice>) => void;
}

/** For each Pattern Yarn, which of the user's own Colorways this Project uses. */
const YarnChoices = ({ pattern, chosen, disabled, onChange }: YarnChoicesProps) => {
  const { t } = useTranslation();
  const { data: choices } = useQuery(colorwayChoicesQueryOptions);
  if (pattern.yarns.length === 0)
    return <p className={patterns.hint}>{t("projects.detail.noYarns")}</p>;

  // Colorways under their Brand and Yarn, as the Directory lists them.
  const groups = Array.groupBy(choices ?? [], (each) => `${each.brandName} · ${each.yarnName}`);
  return (
    <fieldset className={patterns.group}>
      <legend>{t("patterns.yarns.title")}</legend>
      <p className={patterns.hint}>
        {choices?.length === 0 ? t("projects.detail.noColorways") : t("projects.detail.yarnsHint")}
      </p>
      {pattern.yarns.map((yarn) => {
        const colorwayId = chosen.find((choice) => choice.patternYarnId === yarn.id)?.colorwayId;
        const colorway = choices?.find((each) => each.colorway.id === colorwayId)?.colorway;
        const others = chosen.filter((choice) => choice.patternYarnId !== yarn.id);
        return (
          <div key={yarn.id} className={styles.choice}>
            <span className={styles.called}>
              <b>{yarn.label}</b>
              <YarnWeight weight={yarn.weight} />
              {Option.isSome(yarn.color) && (
                <span>{t(`directory.colorFamilies.${yarn.color.value}`)}</span>
              )}
            </span>
            {colorway ? <Swatch colorway={colorway} /> : <span className={styles.noSwatch} />}
            <select
              className={patterns.input}
              aria-label={t("projects.detail.colorway", { label: yarn.label })}
              value={colorway?.id ?? ""}
              disabled={disabled || !choices}
              onChange={(event) => {
                const picked = choices?.find((each) => each.colorway.id === event.target.value);
                onChange(
                  picked
                    ? [...others, { patternYarnId: yarn.id, colorwayId: picked.colorway.id }]
                    : others,
                );
              }}
            >
              <option value="">{t("projects.detail.noColorway")}</option>
              {Object.entries(groups).map(([group, colorways]) => (
                <optgroup key={group} label={group}>
                  {colorways.map(({ colorway: each }) => (
                    <option key={each.id} value={each.id}>
                      {each.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
        );
      })}
    </fieldset>
  );
};
