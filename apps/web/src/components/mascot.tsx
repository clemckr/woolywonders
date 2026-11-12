import type { ReactNode } from "react";

import { useId } from "react";

import styles from "./mascot.module.css";

export type Mood = "idle" | "joie" | "reflexion" | "oups" | "dodo" | "focus";

const openEyes = (
  <>
    <ellipse className={styles.fill} cx="48" cy="62" rx="4.5" ry="6" />
    <ellipse className={styles.fill} cx="72" cy="62" rx="4.5" ry="6" />
    <circle className={styles.glint} cx="46.4" cy="59.4" r="1.6" />
    <circle className={styles.glint} cx="70.4" cy="59.4" r="1.6" />
  </>
);

const EYES: Record<Mood, ReactNode> = {
  idle: openEyes,
  joie: (
    <>
      <path className={styles.line} d="M43 63 Q48 56 53 63" />
      <path className={styles.line} d="M67 63 Q72 56 77 63" />
    </>
  ),
  reflexion: (
    <>
      <ellipse className={styles.fill} cx="50" cy="60" rx="4.2" ry="5.6" />
      <ellipse className={styles.fill} cx="74" cy="60" rx="4.2" ry="5.6" />
      <circle className={styles.glint} cx="51.4" cy="57.6" r="1.5" />
      <circle className={styles.glint} cx="75.4" cy="57.6" r="1.5" />
    </>
  ),
  oups: (
    <>
      <ellipse className={styles.fill} cx="48" cy="63" rx="5" ry="5.6" />
      <ellipse className={styles.fill} cx="72" cy="63" rx="5" ry="5.6" />
      <circle className={styles.glint} cx="46.2" cy="60.8" r="1.7" />
      <circle className={styles.glint} cx="70.2" cy="60.8" r="1.7" />
    </>
  ),
  dodo: (
    <>
      <path className={styles.line} d="M43 62 Q48 66 53 62" />
      <path className={styles.line} d="M67 62 Q72 66 77 62" />
    </>
  ),
  focus: (
    <>
      <ellipse className={styles.fill} cx="48" cy="63" rx="4.5" ry="5" />
      <ellipse className={styles.fill} cx="72" cy="63" rx="4.5" ry="5" />
      <circle className={styles.glint} cx="46.6" cy="61" r="1.4" />
      <circle className={styles.glint} cx="70.6" cy="61" r="1.4" />
    </>
  ),
};

const MOUTHS: Record<Mood, ReactNode> = {
  idle: <path className={styles.line} d="M53 74 Q60 80 67 74" />,
  joie: (
    <>
      <path className={styles.fill} d="M51 72 Q60 87 69 72 Z" />
      <ellipse className={styles.cheek} cx="60" cy="79" rx="4" ry="2.4" />
    </>
  ),
  reflexion: <path className={styles.line} d="M55 76 Q61 73.5 66 77" />,
  oups: <path className={styles.line} d="M49 77 q2.75 -3 5.5 0 t5.5 0 t5.5 0 t5.5 0" />,
  dodo: <path className={styles.line} d="M56 76 Q60 79 64 76" />,
  focus: <path className={styles.line} d="M54 75 Q60 78.5 66 75" />,
};

const EXTRAS: Partial<Record<Mood, ReactNode>> = {
  reflexion: (
    <>
      <path className={styles.line} d="M66 50 Q72 45.5 78 48.5" />
      <g className={styles.dots}>
        <circle cx="94" cy="30" r="2.2" />
        <circle cx="102" cy="23" r="2.8" />
        <circle cx="111" cy="17" r="3.4" />
      </g>
    </>
  ),
  oups: (
    <>
      <path className={styles.line} d="M42 53 L52 50.5" />
      <path className={styles.line} d="M68 50.5 L78 53" />
    </>
  ),
  dodo: (
    <g className={styles.zz}>
      <path className={styles.line} d="M88 31 h8 l-8 9 h8" />
      <path className={styles.line} d="M101 18 h5.5 l-5.5 6.5 h5.5" />
    </g>
  ),
  focus: (
    <>
      <path className={styles.line} d="M42 54.5 L54 55.5" />
      <path className={styles.line} d="M66 55.5 L78 54.5" />
    </>
  ),
};

const STRANDS = [
  [13, -32],
  [25, -32],
  [36, -32],
  [9, 52],
  [21, 52],
] as const;

export interface MascotProps {
  mood?: Mood;
  /** px; 64 in a header, 72 in a summary, 96–120 in an empty state. */
  size?: number;
  animated?: boolean;
  /** Alt text, adapted to the moment. */
  label: string;
  className?: string;
}

/** Pelote. One per screen, never in a repeated list, never alone to carry information. */
export const Mascot = ({
  mood = "idle",
  size = 96,
  animated = true,
  label,
  className,
}: MascotProps) => {
  const clipId = useId();
  return (
    <svg
      className={className ? `${styles.pelote} ${className}` : styles.pelote}
      data-mood={mood}
      data-animated={animated || undefined}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an <img> could not animate Pelote's parts
      role="img"
      aria-label={label}
      viewBox="0 0 120 120"
      width={size}
      height={size}
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="60" cy="62" r="40" />
        </clipPath>
      </defs>
      <ellipse className={styles.shadow} cx="60" cy="112" rx="30" ry="3.6" />
      <g className={styles.figure}>
        <path
          className={styles.tail}
          d="M87 91 C98 98 108 96 108 88 C108 81 99 81 100 87 C101 92 109 95 116 92"
        />
        <circle className={styles.body} cx="60" cy="62" r="40" />
        <g clipPath={`url(#${clipId})`}>
          <g className={styles.strands}>
            {STRANDS.map(([ry, angle]) => (
              <ellipse
                key={`${ry}${angle}`}
                className={styles.strand}
                cx="60"
                cy="62"
                rx="44"
                ry={ry}
                transform={`rotate(${angle} 60 62)`}
              />
            ))}
          </g>
        </g>
        <path className={styles.shine} d="M31 47 A32 32 0 0 1 49 29" />
        <ellipse className={styles.cheek} cx="40" cy="74" rx="5.5" ry="3.2" />
        <ellipse className={styles.cheek} cx="80" cy="74" rx="5.5" ry="3.2" />
        <g className={styles.eyes}>{EYES[mood]}</g>
        {MOUTHS[mood]}
        {EXTRAS[mood]}
      </g>
    </svg>
  );
};
