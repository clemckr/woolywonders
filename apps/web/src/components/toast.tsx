import { useTranslation } from "react-i18next";
import { toast as sonner, Toaster as SonnerToaster } from "sonner";

import type { IconName } from "#/components/icon.tsx";

import { Button } from "#/components/button.tsx";
import { Icon } from "#/components/icon.tsx";

import styles from "./toast.module.css";

type Tone = "success" | "error" | "info";

const ICONS: Record<Tone, IconName> = { success: "check", error: "error", info: "info" };

interface ToastOptions {
  readonly tone?: Tone;
  /** Shows an Undo button; the toast closes once it's pressed. */
  readonly undo?: () => void;
}

const ToastCard = ({
  id,
  message,
  tone,
  undo,
}: {
  id: string | number;
  message: string;
  tone: Tone;
  undo?: (() => void) | undefined;
}) => {
  const { t } = useTranslation();
  return (
    <div className={styles.toast} data-tone={tone}>
      <span className={styles.icon}>
        <Icon name={ICONS[tone]} size={20} />
      </span>
      <p className={styles.message}>{message}</p>
      {undo && (
        <Button
          variant="quiet"
          size="sm"
          onClick={() => {
            undo();
            sonner.dismiss(id);
          }}
        >
          {t("common.undo")}
        </Button>
      )}
      <Button
        variant="quiet"
        size="sm"
        icon="close"
        aria-label={t("common.dismiss")}
        onClick={() => sonner.dismiss(id)}
      />
    </div>
  );
};

/** Shows a toast from anywhere; mount `<Toaster />` once at the root. */
export const toast = (message: string, { tone = "info", undo }: ToastOptions = {}) =>
  sonner.custom((id) => <ToastCard id={id} message={message} tone={tone} undo={undo} />, {
    // Errors and undoable actions stay longer, to be read or reverted.
    duration: tone === "error" || undo ? 6000 : 4000,
  });

const offset = { bottom: "var(--toast-offset)" };

export const Toaster = () => (
  <SonnerToaster
    position="bottom-center"
    className={styles.toaster}
    offset={offset}
    mobileOffset={offset}
    gap={8}
  />
);
