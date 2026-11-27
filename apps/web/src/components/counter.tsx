import { NumberField } from "@base-ui/react/number-field";
import { useTranslation } from "react-i18next";

import { Icon } from "#/components/icon.tsx";

import styles from "./counter.module.css";

export interface CounterProps {
  value?: number;
  defaultValue?: number;
  onValueChange?: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Unit shown after the value: `pel.` */
  unit?: string;
  /** Accessible name of the value. */
  label: string;
  /** `lg` for Focus mode and one-handed use. */
  size?: "md" | "lg";
  className?: string;
}

export const Counter = ({
  value,
  defaultValue,
  onValueChange,
  min = 0,
  max,
  step = 1,
  unit,
  label,
  size = "md",
  className,
}: CounterProps) => {
  const { t } = useTranslation();
  return (
    <NumberField.Root
      value={value}
      defaultValue={defaultValue ?? min}
      onValueChange={(next) => next !== null && onValueChange?.(next)}
      min={min}
      max={max}
      step={step}
      className={className}
    >
      <NumberField.Group className={styles.counter} data-size={size}>
        <NumberField.Decrement
          className={styles.button}
          aria-label={t("ui.counter.decrement", { step })}
        >
          <Icon name="minus" size={20} />
        </NumberField.Decrement>
        <span className={styles.value}>
          <NumberField.Input className={styles.input} aria-label={label} />
          {unit && <span className={styles.unit}>{unit}</span>}
        </span>
        <NumberField.Increment
          className={styles.button}
          aria-label={t("ui.counter.increment", { step })}
        >
          <Icon name="plus" size={20} />
        </NumberField.Increment>
      </NumberField.Group>
    </NumberField.Root>
  );
};
