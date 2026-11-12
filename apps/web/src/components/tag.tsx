import type { ReactNode } from "react";

import type { IconName } from "#/components/icon.tsx";

import { Icon } from "#/components/icon.tsx";

import styles from "./tag.module.css";

export type Hue = "laines" | "patterns" | "projets";

export interface TagProps {
  tone?: "neutral" | Hue | "success" | "warning" | "danger" | "rose";
  /** Status tones get their icon by default (a state is never colour alone); `null` removes it. */
  icon?: IconName | null;
  children?: ReactNode;
  className?: string;
}

const STATUS_ICON: Partial<Record<NonNullable<TagProps["tone"]>, IconName>> = {
  success: "check",
  warning: "alerte",
  danger: "erreur",
};

export const Tag = ({
  tone = "neutral",
  icon = STATUS_ICON[tone],
  children,
  className,
}: TagProps) => (
  <span className={className ? `${styles.tag} ${className}` : styles.tag} data-tone={tone}>
    {icon && <Icon name={icon} size={14} filled={icon === "coeur"} />}
    {children}
  </span>
);
