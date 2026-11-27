import type { ReactNode } from "react";

import type { Mood } from "#/components/mascot.tsx";

import { Mascot } from "#/components/mascot.tsx";

import styles from "./empty-state.module.css";

export interface EmptyStateProps {
  /** What is empty, warmly: “Your wishlist is still asleep”. */
  title: ReactNode;
  /** What the list is for. */
  children?: ReactNode;
  /** The first action, a primary `Button`. */
  action?: ReactNode;
  mood?: Mood;
  size?: number;
  mascotLabel: string;
  className?: string;
}

export const EmptyState = ({
  title,
  children,
  action,
  mood = "sleep",
  size = 112,
  mascotLabel,
  className,
}: EmptyStateProps) => (
  <div className={className ? `${styles.empty} ${className}` : styles.empty}>
    <Mascot mood={mood} size={size} label={mascotLabel} />
    <h3 className={styles.title}>{title}</h3>
    {children && <p className={styles.text}>{children}</p>}
    {action && <div className={styles.action}>{action}</div>}
  </div>
);
