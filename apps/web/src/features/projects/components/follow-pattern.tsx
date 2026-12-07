import type { PatternId, ProjectId, ProjectSummary } from "@woolywonders/core";

import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { ProjectJson } from "#/features/projects/services/project-service.ts";

import { Button } from "#/components/button.tsx";
import { Icon } from "#/components/icon.tsx";
import patterns from "#/features/patterns/components/patterns.module.css";
import {
  projectErrorKey,
  projectQueryOptions,
  projectsHoldingQueryOptions,
  useProjectMutations,
} from "#/features/projects/hooks/use-project.ts";

import styles from "./projects.module.css";

/**
 * Follows a Pattern from its own page. Focus mode always runs inside a Project (ADR 0002): with
 * none holding the Pattern one is made in the same tap, otherwise the user picks which to resume.
 */
export const FollowPattern = ({ pattern }: { pattern: { id: PatternId; name: string } }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { create } = useProjectMutations();
  // The Projects holding the Pattern, once asked for.
  const [holding, setHolding] = useState<ReadonlyArray<ProjectSummary>>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  // Into the Pattern's first occurrence that is not done.
  const enter = (project: ProjectJson) => {
    const items = project.patterns.filter((item) => item.patternId === pattern.id);
    const item = items.find(({ progress }) => !progress.done) ?? items[0];
    if (!item) return;
    void navigate({
      to: "/projects/$projectId/focus/$projectPatternId",
      params: { projectId: project.id, projectPatternId: item.id },
    });
  };
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setFailure(undefined);
    try {
      await work();
    } catch (cause) {
      setFailure(t(`errors.${projectErrorKey(cause)}`));
    }
    setBusy(false);
  };
  const start = async () =>
    enter(
      await create.mutateAsync({ name: pattern.name, patternIds: [pattern.id], numbered: true }),
    );
  const follow = () =>
    run(async () => {
      const projects = await queryClient.fetchQuery(projectsHoldingQueryOptions(pattern.id));
      if (projects.length === 0) await start();
      else setHolding(projects);
    });
  const resume = (id: ProjectId) =>
    run(async () => enter(await queryClient.fetchQuery(projectQueryOptions(id))));

  return (
    <>
      <Button icon="play" disabled={busy} aria-expanded={holding !== undefined} onClick={follow}>
        {t("projects.detail.follow")}
      </Button>
      {failure && (
        <p className={`${patterns.alert} ${styles.follow}`} role="alert">
          <Icon name="error" size={20} />
          {failure}
        </p>
      )}
      {holding && (
        <div className={`${patterns.note} ${styles.follow}`}>
          <span>{t("projects.follow.choose")}</span>
          {holding.map((project) => (
            <Button key={project.id} size="sm" disabled={busy} onClick={() => resume(project.id)}>
              {t("projects.follow.resumeIn", project)}
            </Button>
          ))}
          <Button variant="quiet" size="sm" icon="plus" disabled={busy} onClick={() => run(start)}>
            {t("projects.new")}
          </Button>
        </div>
      )}
    </>
  );
};
