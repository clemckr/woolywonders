import { remainingValues } from "#/features/stash/lib/stash-groups.ts";

import styles from "./stash.module.css";

/** Six notches, one per remaining value; lit up to `remaining`. */
export const Notches = ({ remaining }: { remaining: number }) => (
  <span className={styles.notches} aria-hidden="true">
    {remainingValues.map((value) => (
      <span key={value} className={styles.notch} data-on={value <= remaining || undefined} />
    ))}
  </span>
);
