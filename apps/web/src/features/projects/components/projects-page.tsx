import type { ProjectId } from "@woolywonders/core";

import { useSuspenseQuery } from "@tanstack/react-query";
import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import { DateTime } from "effect";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "#/components/button.tsx";
import { EmptyState } from "#/components/empty-state.tsx";
import { Icon } from "#/components/icon.tsx";
import { Tag } from "#/components/tag.tsx";
import patterns from "#/features/patterns/components/patterns.module.css";
import {
  projectErrorKey,
  projectsQueryOptions,
  useProjectMutations,
} from "#/features/projects/hooks/use-project.ts";
import stash from "#/features/stash/components/stash.module.css";

const NOTE_MS = 6000;

/** Projects: what the user is making, each with how many of its Patterns are done. */
export const ProjectsPage = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { data: projects } = useSuspenseQuery(projectsQueryOptions);
  const { create, remove } = useProjectMutations();
  // The Project whose deletion waits for a second click.
  const [confirming, setConfirming] = useState<ProjectId>();
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();

  // A note, such as a deletion's, goes after a while; an error stays until the next try.
  useEffect(() => {
    if (!message || message.error) return;
    const timer = setTimeout(() => setMessage(undefined), NOTE_MS);
    return () => clearTimeout(timer);
  }, [message]);

  const fail = (cause: unknown) =>
    setMessage({ text: t(`errors.${projectErrorKey(cause)}`), error: true });

  // A new Project opens at once: its name and its Patterns are given there.
  const addButton = (
    <Button
      variant="primary"
      icon="plus"
      disabled={create.isPending}
      onClick={() =>
        create.mutate(
          { name: t("projects.untitled") },
          {
            onSuccess: ({ id }) =>
              void navigate({ to: "/projects/$projectId", params: { projectId: id } }),
            onError: fail,
          },
        )
      }
    >
      {t("projects.new")}
    </Button>
  );
  const status = message && (
    <div
      className={message.error ? patterns.alert : patterns.note}
      role={message.error ? "alert" : "status"}
    >
      {message.error && <Icon name="error" size={20} />}
      {message.text}
    </div>
  );

  if (projects.length === 0)
    return (
      <>
        <EmptyState
          className={stash.none}
          title={t("projects.empty.title")}
          mascotLabel={t("directory.emptyMascot")}
          action={addButton}
        >
          {t("projects.empty.description")}
        </EmptyState>
        {status}
      </>
    );

  return (
    <div className={stash.page}>
      <div className={stash.head}>
        <p className={stash.sum}>
          <b>{projects.length}</b>{" "}
          {t("projects.count", { count: projects.length }).replace(/^\d+\s*/, "")}
        </p>
        {addButton}
      </div>
      {status}

      <ul className={patterns.list}>
        {projects.map((project) => (
          <li key={project.id} className={patterns.row}>
            <div className={patterns.id}>
              <h2 className={stash.name}>
                <Link
                  to="/projects/$projectId"
                  params={{ projectId: project.id }}
                  className={patterns.link}
                >
                  {project.name}
                </Link>
              </h2>
              <p className={stash.sub}>
                {project.patternCount === 0
                  ? t("projects.noPatterns")
                  : t("projects.done", { count: project.doneCount, total: project.patternCount })}
                {" · "}
                {t("patterns.updated", {
                  date: DateTime.formatLocal(project.updatedAt, {
                    locale: i18n.resolvedLanguage,
                    dateStyle: "long",
                  }),
                })}
              </p>
            </div>
            <div className={patterns.act}>
              {project.patternCount > 0 && project.doneCount === project.patternCount && (
                <Tag tone="success">{t("projects.detail.done")}</Tag>
              )}
              {confirming === project.id && <span>{t("projects.deleteWarning")}</span>}
              <Button
                variant={confirming === project.id ? "danger" : "quiet"}
                size="sm"
                disabled={remove.isPending}
                aria-label={
                  confirming === project.id
                    ? t("patterns.deleteConfirmNamed", project)
                    : t("patterns.deleteNamed", project)
                }
                onClick={() => {
                  if (confirming !== project.id) return setConfirming(project.id);
                  remove.mutate(project.id, {
                    onSuccess: () => setMessage({ text: t("patterns.deleted", project) }),
                    onError: fail,
                  });
                }}
              >
                {confirming === project.id ? t("patterns.deleteConfirm") : t("patterns.delete")}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
};

/** Shown by the routes when Projects fail to load; retrying re-runs their loader. */
export const ProjectsPageError = () => {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <div role="alert">
      <EmptyState
        className={stash.none}
        title={t("projects.loadError.title")}
        mood="oops"
        size={104}
        mascotLabel={t("directory.loadError.mascot")}
        action={
          <Button onClick={() => void router.invalidate()}>{t("directory.loadError.retry")}</Button>
        }
      >
        {t("directory.loadError.text")}
      </EmptyState>
    </div>
  );
};

/** Shown by the routes only when loading takes a while. */
export const ProjectsPageSkeleton = () => {
  const { t } = useTranslation();
  return (
    <div className={stash.page}>
      <output className={stash.srOnly}>{t("projects.loading")}</output>
      <div className={patterns.list} aria-hidden="true">
        {["a", "b", "c"].map((row) => (
          <span key={row} className={`${patterns.row} ${stash.bone}`} />
        ))}
      </div>
    </div>
  );
};

/** Shown by the routes for an id that is not a Project of the user's. */
export const ProjectNotFoundPage = () => {
  const { t } = useTranslation();
  return (
    <EmptyState
      className={stash.none}
      title={t("projects.notFound.title")}
      mood="oops"
      size={104}
      mascotLabel={t("directory.loadError.mascot")}
      action={
        <Button variant="primary" render={<Link to="/projects" />} nativeButton={false}>
          {t("projects.notFound.back")}
        </Button>
      }
    >
      {t("patterns.notFound.text")}
    </EmptyState>
  );
};
