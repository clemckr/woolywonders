import { Dialog } from "@base-ui/react/dialog";
import { Link } from "@tanstack/react-router";
import { Option } from "effect";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { PatternJson } from "#/features/patterns/services/pattern-service.ts";

import { Button } from "#/components/button.tsx";
import { EmptyState } from "#/components/empty-state.tsx";
import { Field } from "#/components/field.tsx";
import { Icon } from "#/components/icon.tsx";
import { patternErrorText, usePatternMutations } from "#/features/patterns/hooks/use-pattern.ts";
import stash from "#/features/stash/components/stash.module.css";

import styles from "./patterns.module.css";

/**
 * Sharing a Pattern, by its owner: makes the link of a Shared Pattern, shows it to copy, and
 * revokes it. Sharing again after a revoke gives a new link.
 */
export const SharePattern = ({ pattern }: { pattern: PatternJson }) => {
  const { t } = useTranslation();
  const { share, unshare } = usePatternMutations();
  const [open, setOpen] = useState(false);
  // Revoking waits for a second click.
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState(false);
  const [failure, setFailure] = useState<string>();
  const fail = (cause: unknown) => setFailure(patternErrorText(t, cause));
  const busy = share.isPending || unshare.isPending;
  const link = Option.map(
    pattern.shareToken,
    (token) => `${window.location.origin}/shared/${token}`,
  );

  return (
    <>
      <Button onClick={() => setOpen(true)}>{t("patterns.share.action")}</Button>
      <Dialog.Root
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          setConfirming(false);
          setCopied(false);
          setFailure(undefined);
        }}
      >
        <Dialog.Portal>
          <Dialog.Backdrop className={stash.backdrop} />
          <Dialog.Popup className={stash.dialog}>
            <Dialog.Close
              className={stash.dialogClose}
              aria-label={t("directory.form.close")}
              render={<Button variant="quiet" icon="fermer" />}
            />
            <Dialog.Title className={stash.dialogTitle}>
              {t("patterns.share.title", pattern)}
            </Dialog.Title>
            {failure && (
              <div className={styles.alert} role="alert">
                <Icon name="erreur" size={20} />
                {failure}
              </div>
            )}
            {Option.isNone(link) ? (
              <div className={stash.dialogActions}>
                <Button
                  variant="primary"
                  disabled={busy}
                  onClick={() => {
                    setFailure(undefined);
                    share.mutate(pattern.id, { onError: fail });
                  }}
                >
                  {t("patterns.share.create")}
                </Button>
              </div>
            ) : (
              <>
                <Field
                  label={t("patterns.share.link")}
                  readOnly
                  value={link.value}
                  onFocus={(event) => event.currentTarget.select()}
                />
                {confirming && <p className={styles.hint}>{t("patterns.share.revokeWarning")}</p>}
                <div className={stash.dialogActions}>
                  <Button
                    variant={confirming ? "danger" : "quiet"}
                    disabled={busy}
                    onClick={() => {
                      if (!confirming) return setConfirming(true);
                      setFailure(undefined);
                      unshare.mutate(pattern.id, {
                        onSuccess: () => setCopied(false),
                        onError: fail,
                        onSettled: () => setConfirming(false),
                      });
                    }}
                  >
                    {confirming ? t("patterns.share.revokeConfirm") : t("patterns.share.revoke")}
                  </Button>
                  <Button
                    variant="primary"
                    {...(copied && { icon: "check" })}
                    onClick={() =>
                      // Refused, e.g. without the permission: the field is there to copy from.
                      void navigator.clipboard.writeText(link.value).then(
                        () => setCopied(true),
                        () => {},
                      )
                    }
                  >
                    {copied ? t("patterns.share.copied") : t("patterns.share.copy")}
                  </Button>
                </div>
              </>
            )}
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
};

/** Shown by the route of a share link that was revoked, replaced or never existed. */
export const ShareLinkNotFoundPage = () => {
  const { t } = useTranslation();
  return (
    <EmptyState
      className={stash.none}
      title={t("patterns.shareLink.notFound.title")}
      mood="oups"
      size={104}
      mascotLabel={t("directory.loadError.mascot")}
      action={
        <Button variant="primary" render={<Link to="/patterns" />} nativeButton={false}>
          {t("patterns.notFound.back")}
        </Button>
      }
    >
      {t("patterns.shareLink.notFound.text")}
    </EmptyState>
  );
};
