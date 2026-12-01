import type { PatternId } from "@woolywonders/core";

import { useSuspenseQuery } from "@tanstack/react-query";
import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import { DateTime } from "effect";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "#/components/button.tsx";
import { EmptyState } from "#/components/empty-state.tsx";
import { Icon } from "#/components/icon.tsx";
import { Tag } from "#/components/tag.tsx";
import {
  patternErrorText,
  patternsQueryOptions,
  usePatternMutations,
} from "#/features/patterns/hooks/use-pattern.ts";
import stash from "#/features/stash/components/stash.module.css";

import styles from "./patterns.module.css";

const NOTE_MS = 6000;

/** Patterns: the user's Written Patterns and PDF Patterns, each opening on its own page. */
export const PatternsPage = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { data: patterns } = useSuspenseQuery(patternsQueryOptions);
  const { create, upload, remove } = usePatternMutations();
  const picker = useRef<HTMLInputElement>(null);
  // The Pattern whose deletion waits for a second click.
  const [confirming, setConfirming] = useState<PatternId>();
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();

  // A note, such as a deletion's, goes after a while; an error stays until the next try.
  useEffect(() => {
    if (!message || message.error) return;
    const timer = setTimeout(() => setMessage(undefined), NOTE_MS);
    return () => clearTimeout(timer);
  }, [message]);

  const fail = (cause: unknown) => setMessage({ text: patternErrorText(t, cause), error: true });
  const open = ({ id }: { id: PatternId }) =>
    void navigate({ to: "/patterns/$patternId", params: { patternId: id } });

  const addButton = (
    <span className={styles.act}>
      {/* The Upload: a hidden file input opened by its button, so it's one tab stop. */}
      <input
        ref={picker}
        type="file"
        accept="application/pdf"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          setMessage(undefined);
          upload.mutate(file, { onSuccess: open, onError: fail });
        }}
      />
      <Button disabled={upload.isPending} onClick={() => picker.current?.click()}>
        {upload.isPending ? t("patterns.uploading") : t("patterns.upload")}
      </Button>
      <Button
        variant="primary"
        icon="plus"
        disabled={create.isPending}
        onClick={() => create.mutate(t("patterns.untitled"), { onSuccess: open, onError: fail })}
      >
        {t("patterns.new")}
      </Button>
    </span>
  );
  const status = message && (
    <div
      className={message.error ? styles.alert : styles.note}
      role={message.error ? "alert" : "status"}
    >
      {message.error && <Icon name="error" size={20} />}
      {message.text}
    </div>
  );

  if (patterns.length === 0)
    return (
      <>
        <EmptyState
          className={stash.none}
          title={t("patterns.empty.title")}
          mascotLabel={t("directory.emptyMascot")}
          action={addButton}
        >
          {t("patterns.empty.description")}
        </EmptyState>
        {status}
      </>
    );

  return (
    <div className={stash.page}>
      <div className={stash.head}>
        <p className={stash.sum}>
          <b>{patterns.length}</b>{" "}
          {t("patterns.count", { count: patterns.length }).replace(/^\d+\s*/, "")}
        </p>
        {addButton}
      </div>
      {status}

      <ul className={styles.list}>
        {patterns.map((pattern) => (
          <li key={pattern.id} className={styles.row}>
            <div className={styles.id}>
              <h2 className={stash.name}>
                <Link
                  to="/patterns/$patternId"
                  params={{ patternId: pattern.id }}
                  className={`${styles.link} ${styles.stretch}`}
                >
                  {pattern.name}
                </Link>
              </h2>
              <p className={stash.sub}>
                <Tag tone={pattern.kind === "pdf" ? "patterns" : "neutral"}>
                  {t(`patterns.kinds.${pattern.kind}`)}
                </Tag>{" "}
                {!pattern.owned && <Tag tone="patterns">{t("patterns.shared.withYou")}</Tag>}{" "}
                <span>
                  {t("patterns.updated", {
                    date: DateTime.formatLocal(pattern.updatedAt, {
                      locale: i18n.resolvedLanguage,
                      dateStyle: "long",
                    }),
                  })}
                </span>
              </p>
            </div>
            {/* Only its owner deletes a Pattern. */}
            {pattern.owned && (
              <div className={styles.act}>
                {confirming === pattern.id && (
                  <span>
                    {t(
                      pattern.kind === "pdf"
                        ? "patterns.deleteWarningPdf"
                        : "patterns.deleteWarning",
                    )}
                  </span>
                )}
                <Button
                  variant={confirming === pattern.id ? "danger" : "quiet"}
                  size="sm"
                  disabled={remove.isPending}
                  aria-label={
                    confirming === pattern.id
                      ? t("patterns.deleteConfirmNamed", pattern)
                      : t("patterns.deleteNamed", pattern)
                  }
                  onClick={() => {
                    if (confirming !== pattern.id) return setConfirming(pattern.id);
                    remove.mutate(pattern.id, {
                      onSuccess: () => setMessage({ text: t("patterns.deleted", pattern) }),
                      onError: fail,
                    });
                  }}
                >
                  {confirming === pattern.id ? t("patterns.deleteConfirm") : t("patterns.delete")}
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};

/** Shown by the routes when Patterns fail to load; retrying re-runs their loader. */
export const PatternsPageError = () => {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <div role="alert">
      <EmptyState
        className={stash.none}
        title={t("patterns.loadError.title")}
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
export const PatternsPageSkeleton = () => {
  const { t } = useTranslation();
  return (
    <div className={stash.page}>
      <output className={stash.srOnly}>{t("patterns.loading")}</output>
      <div className={styles.list} aria-hidden="true">
        {["a", "b", "c"].map((row) => (
          <span key={row} className={`${styles.row} ${stash.bone}`} />
        ))}
      </div>
    </div>
  );
};
