import type { Resource, ResourceId } from "@woolywonders/core";

import {
  FileContentType,
  HttpUrl,
  MAX_FILE_SIZE_BYTES,
  MAX_RESOURCES_PER_PATTERN,
  MAX_TEXT_LENGTH,
  MAX_URL_LENGTH,
} from "@woolywonders/core";
import { Effect, Option, Schema } from "effect";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import type { PatternJson } from "#/features/patterns/services/pattern-service.ts";

import { Button } from "#/components/button.tsx";
import { Field } from "#/components/field.tsx";
import { Icon } from "#/components/icon.tsx";
import { patternErrorText, useResourceChange } from "#/features/patterns/hooks/use-pattern.ts";
import { resourceFileUrl } from "#/features/patterns/services/pattern-service.ts";

import styles from "./patterns.module.css";

// The title field takes the focus when Rename opens it.
const focusOnce = (input: HTMLInputElement | null) => input?.focus();

// Anything but http and https is refused, so that a `javascript:` URL never reaches an `href`.
const decodeUrl = Schema.decodeUnknownOption(HttpUrl);

const kindOf = (resource: Resource) =>
  resource.kind === "link" ? "link" : resource.contentType === "application/pdf" ? "pdf" : "image";

/**
 * The Resources of a Pattern, Written or PDF: links and files in order. Each change is saved at
 * once, on its own, never with the Pattern. A viewer of a Shared Pattern opens them and changes
 * nothing.
 */
export const Resources = ({
  pattern,
  readOnly = false,
}: {
  pattern: Pick<PatternJson, "id" | "resources">;
  readOnly?: boolean;
}) => {
  const { t } = useTranslation();
  const heading = useId();
  const { id, resources } = pattern;
  const change = useResourceChange(id);
  const picker = useRef<HTMLInputElement>(null);
  const [failure, setFailure] = useState<string>();
  // The Resource whose deletion waits for a second click.
  const [confirming, setConfirming] = useState<ResourceId>();
  const [renaming, setRenaming] = useState<{ id: ResourceId; title: string }>();
  const [link, setLink] = useState({ url: "", title: "" });
  const [urlRefused, setUrlRefused] = useState(false);
  const [sending, setSending] = useState(false);

  const run = (work: Parameters<typeof change.mutate>[0], onSuccess?: () => void) => {
    setFailure(undefined);
    setConfirming(undefined);
    change.mutate(work, {
      ...(onSuccess && { onSuccess }),
      onError: (cause) => setFailure(patternErrorText(t, cause)),
    });
  };

  // Untitled, a link goes by its site and a file by what it is.
  const nameOf = (resource: Resource) =>
    Option.getOrElse(resource.title, () =>
      resource.kind === "link"
        ? new URL(resource.url).hostname
        : t(`patterns.resources.kinds.${kindOf(resource)}`),
    );

  const move = (index: number, by: number) => {
    const ids = resources.map((resource) => resource.id);
    const moved = ids[index];
    if (!moved) return;
    const order = ids.toSpliced(index, 1).toSpliced(index + by, 0, moved);
    run((patterns) => patterns.reorderResources(id, order));
  };

  const rename = (resource: Resource, title: string) => {
    if (title.trim() === Option.getOrElse(resource.title, () => "")) return setRenaming(undefined);
    run(
      (patterns) =>
        patterns
          .renameResource(id, resource.id, title)
          .pipe(
            Effect.map((renamed) =>
              resources.map((other) => (other.id === renamed.id ? renamed : other)),
            ),
          ),
      () => setRenaming(undefined),
    );
  };

  const addLink = () => {
    const url = link.url.trim();
    if (Option.isNone(decodeUrl(url))) return setUrlRefused(true);
    run(
      (patterns) =>
        patterns.addLink(id, url, link.title).pipe(Effect.map((added) => [...resources, added])),
      () => setLink({ url: "", title: "" }),
    );
  };

  const addFile = (file: File) => {
    setSending(true);
    setFailure(undefined);
    setConfirming(undefined);
    change.mutate(
      (patterns) => patterns.addFile(id, file).pipe(Effect.map((added) => [...resources, added])),
      {
        onError: (cause) => setFailure(patternErrorText(t, cause)),
        onSettled: () => setSending(false),
      },
    );
  };

  const busy = change.isPending;
  const full = resources.length >= MAX_RESOURCES_PER_PATTERN;

  return (
    <section className={styles.resources} aria-labelledby={heading}>
      <h2 id={heading} className={styles.heading}>
        {t("patterns.resources.title")}
      </h2>
      <p className={styles.hint}>
        {t(readOnly ? "patterns.resources.hintShared" : "patterns.resources.hint")}
      </p>
      {failure && (
        <div className={styles.alert} role="alert">
          <Icon name="erreur" size={20} />
          {failure}
        </div>
      )}

      {resources.length === 0 ? (
        <p className={styles.hint}>{t("patterns.resources.empty")}</p>
      ) : (
        <ol className={styles.list}>
          {resources.map((resource, index) => {
            const name = nameOf(resource);
            return (
              <li key={resource.id} className={styles.row}>
                <div className={styles.id}>
                  {renaming?.id === resource.id ? (
                    <input
                      className={styles.input}
                      aria-label={t("patterns.resources.titleOf", { name })}
                      title={t("patterns.resources.titleHint")}
                      maxLength={MAX_TEXT_LENGTH}
                      ref={focusOnce}
                      value={renaming.title}
                      onChange={(event) =>
                        setRenaming({ id: resource.id, title: event.target.value })
                      }
                      onBlur={() => rename(resource, renaming.title)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") event.currentTarget.blur();
                        if (event.key === "Escape") setRenaming(undefined);
                      }}
                    />
                  ) : (
                    <a
                      className={styles.link}
                      href={
                        resource.kind === "link" ? resource.url : resourceFileUrl(id, resource.id)
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {name}
                    </a>
                  )}
                  <span className={styles.hint}>
                    {t(`patterns.resources.kinds.${kindOf(resource)}`)}
                  </span>
                </div>
                {!readOnly && (
                  <div className={styles.act}>
                    {confirming === resource.id && (
                      <span>{t("patterns.resources.removeWarning")}</span>
                    )}
                    <Button
                      variant="quiet"
                      size="sm"
                      disabled={busy}
                      aria-label={t("patterns.resources.renameNamed", { name })}
                      onClick={() =>
                        setRenaming({
                          id: resource.id,
                          title: Option.getOrElse(resource.title, () => ""),
                        })
                      }
                    >
                      {t("patterns.resources.rename")}
                    </Button>
                    <Button
                      variant="quiet"
                      size="sm"
                      icon="monter"
                      aria-label={t("patterns.editor.moveUp", { line: name })}
                      disabled={index === 0 || busy}
                      onClick={() => move(index, -1)}
                    />
                    <Button
                      variant="quiet"
                      size="sm"
                      icon="descendre"
                      aria-label={t("patterns.editor.moveDown", { line: name })}
                      disabled={index === resources.length - 1 || busy}
                      onClick={() => move(index, 1)}
                    />
                    <Button
                      variant={confirming === resource.id ? "danger" : "quiet"}
                      size="sm"
                      disabled={busy}
                      aria-label={
                        confirming === resource.id
                          ? t("patterns.deleteConfirmNamed", { name })
                          : t("patterns.deleteNamed", { name })
                      }
                      onClick={() => {
                        if (confirming !== resource.id) return setConfirming(resource.id);
                        run((patterns) =>
                          patterns
                            .removeResource(id, resource.id)
                            .pipe(Effect.as(resources.filter((other) => other.id !== resource.id))),
                        );
                      }}
                    >
                      {confirming === resource.id
                        ? t("patterns.deleteConfirm")
                        : t("patterns.delete")}
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {readOnly ? null : full ? (
        <p className={styles.hint}>
          {t("patterns.resources.limit", { max: MAX_RESOURCES_PER_PATTERN })}
        </p>
      ) : (
        <>
          <form
            className={styles.linkForm}
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              addLink();
            }}
          >
            <Field
              label={t("patterns.resources.url")}
              inputMode="url"
              autoCapitalize="off"
              spellCheck={false}
              placeholder="https://"
              maxLength={MAX_URL_LENGTH}
              value={link.url}
              error={urlRefused ? t("patterns.resources.urlInvalid") : undefined}
              onChange={(event) => {
                setLink({ ...link, url: event.target.value });
                setUrlRefused(false);
              }}
            />
            <Field
              label={t("patterns.resources.linkTitle")}
              maxLength={MAX_TEXT_LENGTH}
              value={link.title}
              onChange={(event) => setLink({ ...link, title: event.target.value })}
            />
            <Button type="submit" icon="plus" disabled={busy}>
              {t("patterns.resources.addLink")}
            </Button>
          </form>
          <div className={styles.act}>
            {/* A hidden file input opened by its button, so it's one tab stop. */}
            <input
              ref={picker}
              type="file"
              accept={FileContentType.literals.join(",")}
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) addFile(file);
              }}
            />
            <span>
              {t("patterns.resources.fileHint", { max: MAX_FILE_SIZE_BYTES / 1024 ** 2 })}
            </span>
            <Button icon="plus" disabled={busy} onClick={() => picker.current?.click()}>
              {sending ? t("patterns.resources.sending") : t("patterns.resources.addFile")}
            </Button>
          </div>
        </>
      )}
    </section>
  );
};
