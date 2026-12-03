import { Button as BaseButton } from "@base-ui/react/button";

import type { IconName } from "#/components/icon.tsx";

import { Icon } from "#/components/icon.tsx";

import styles from "./button.module.css";

export interface ButtonProps extends Omit<BaseButton.Props, "className"> {
  /**
   * `primary`: once per screen. `secondary`: frequent actions (default). `quiet`: tertiary, cancel.
   * `danger`: deletion, naming the object. `night` / `accent`: Focus mode only, on `night`.
   */
  variant?: "primary" | "secondary" | "quiet" | "danger" | "night" | "accent";
  size?: "sm" | "md" | "lg";
  icon?: IconName | undefined;
  iconEnd?: IconName;
  className?: string;
}

/** Without `children` the button is square: give it an `aria-label`. */
export const Button = ({
  variant = "secondary",
  size = "md",
  icon,
  iconEnd,
  className,
  children,
  ...props
}: ButtonProps) => (
  <BaseButton
    {...props}
    className={className ? `${styles.button} ${className}` : styles.button}
    data-variant={variant}
    data-size={size}
    data-icon-only={(icon && !children) || undefined}
  >
    {icon && <Icon name={icon} size={size === "lg" ? 26 : 20} />}
    {children && <span>{children}</span>}
    {iconEnd && <Icon name={iconEnd} size={20} />}
  </BaseButton>
);
