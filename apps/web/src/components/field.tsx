import type { ReactNode } from "react";

import { Field as BaseField } from "@base-ui/react/field";
import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Icon } from "#/components/icon.tsx";

import styles from "./field.module.css";

export interface FieldProps extends Omit<BaseField.Control.Props, "className"> {
  label: ReactNode;
  hint?: ReactNode;
  /** Names the problem then the way out. Replaces the hint and marks the field invalid. */
  error?: ReactNode;
  /** Unit shown inside the field: `m`, `g`, `mm`, `pel.` */
  suffix?: string;
  multiline?: boolean;
  /** Replaces the text input, e.g. a `Select`; the label, hint and error stay. */
  control?: ReactNode;
  className?: string;
}

export const Field = ({
  label,
  hint,
  error,
  suffix,
  multiline = false,
  control,
  className,
  name,
  disabled,
  type,
  ...props
}: FieldProps) => {
  const { t } = useTranslation();
  const [revealed, setRevealed] = useState(false);
  const isPassword = type === "password";

  return (
    <BaseField.Root
      className={className ? `${styles.field} ${className}` : styles.field}
      invalid={Boolean(error)}
      name={name}
      disabled={disabled}
    >
      <BaseField.Label
        className={styles.label}
        {...(control && { nativeLabel: false, render: <div /> })}
      >
        {label}
      </BaseField.Label>
      <div className={styles.control}>
        {control ?? (
          <BaseField.Control
            {...props}
            type={isPassword && revealed ? "text" : type}
            className={styles.input}
            {...(multiline && { render: <textarea /> })}
          />
        )}
        {isPassword && (
          <button
            type="button"
            className={styles.reveal}
            aria-label={t("ui.field.showPassword")}
            aria-pressed={revealed}
            disabled={disabled}
            onClick={() => setRevealed((value) => !value)}
          >
            {revealed ? <EyeOff size={20} aria-hidden /> : <Eye size={20} aria-hidden />}
          </button>
        )}
        {suffix && (
          <span className={styles.suffix} aria-hidden="true">
            {suffix}
          </span>
        )}
      </div>
      {error ? (
        <BaseField.Error className={styles.error} match>
          <Icon name="error" size={16} />
          {error}
        </BaseField.Error>
      ) : (
        hint && <BaseField.Description className={styles.hint}>{hint}</BaseField.Description>
      )}
    </BaseField.Root>
  );
};
