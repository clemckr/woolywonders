import type { ReactNode } from "react";

import { Popover } from "@base-ui/react/popover";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { IconName } from "#/components/icon.tsx";

import { Button } from "#/components/button.tsx";

import styles from "./confirm-delete.module.css";

export interface ConfirmDeleteProps {
  /** The trigger's text, e.g. "Delete". */
  label: string;
  /** The trigger's accessible name, naming the object, when `label` alone does not. */
  labelNamed?: string;
  /** The danger button's text, e.g. "Confirm deletion". */
  confirmLabel: string;
  confirmLabelNamed?: string;
  /** What is lost, shown above Cancel / Confirm. */
  warning: ReactNode;
  size?: "sm" | "md";
  /** Shows only this icon on the trigger, `label` becoming its accessible name. */
  icon?: IconName;
  disabled?: boolean;
  onConfirm: () => void;
}

/**
 * Every destructive action: the trigger opens a popover with the warning, Cancel and Confirm.
 * It floats over the page, so nothing around the trigger moves.
 */
export const ConfirmDelete = ({
  label,
  labelNamed,
  confirmLabel,
  confirmLabelNamed,
  warning,
  size = "sm",
  icon,
  disabled,
  onConfirm,
}: ConfirmDeleteProps) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        render={<Button variant="quiet" size={size} icon={icon} className={styles.trigger} />}
        disabled={disabled}
        aria-label={labelNamed ?? (icon ? label : undefined)}
      >
        {icon ? undefined : label}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className={styles.positioner} side="bottom" align="end" sideOffset={8}>
          <Popover.Popup className={styles.popup}>
            <Popover.Description className={styles.warning}>{warning}</Popover.Description>
            <div className={styles.actions}>
              <Popover.Close render={<Button variant="quiet" size="sm" />}>
                {t("directory.form.cancel")}
              </Popover.Close>
              <Button
                variant="danger"
                size="sm"
                disabled={disabled}
                aria-label={confirmLabelNamed}
                onClick={() => {
                  setOpen(false);
                  onConfirm();
                }}
              >
                {confirmLabel}
              </Button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
};
