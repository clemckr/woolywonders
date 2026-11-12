import { Progress as BaseProgress } from "@base-ui/react/progress";
import { useLayoutEffect, useRef, useState } from "react";

import type { Hue } from "#/components/tag.tsx";

import styles from "./progress.module.css";

/* Le Fil: a horizontal S with fixed wavelength and amplitude, drawn in px, never scaled. */
export const FIL = {
  sm: { lambda: 112, amp: 3, height: 16, stroke: 4, track: 1.5 },
  lg: { lambda: 112, amp: 4, height: 24, stroke: 6, track: 2 },
  decor: { lambda: 336, amp: 32, height: 72, stroke: 6, track: 0 },
} as const;

export type FilSize = keyof typeof FIL;

const r = (x: number) => Math.round(x * 100) / 100;

/**
 * SVG path of the fil for a width in px; `""` under one wavelength (show the value text alone).
 * Half-waves = nearest integer to width / (λ / 2), two at least, so the real wavelength flexes to
 * land on the right edge while the amplitude never changes. Redraw on resize, never stretch.
 */
export const filPath = (width: number, size: FilSize = "sm") => {
  const f = FIL[size];
  const pad = f.stroke / 2;
  const w = width - f.stroke;
  if (w < f.lambda) return "";
  const n = Math.max(2, Math.round(w / (f.lambda / 2)));
  const half = w / n;
  const mid = f.height / 2;
  let d = `M${r(pad)} ${mid} Q${r(pad + half / 2)} ${mid - 2 * f.amp} ${r(pad + half)} ${mid}`;
  for (let i = 2; i <= n; i++) d += ` T${r(pad + half * i)} ${mid}`;
  return d;
};

const useWidth = <T extends HTMLElement>() => {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.round(entry?.contentRect.width ?? 0)),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
};

export interface ProgressProps {
  /** 0–1. */
  value: number;
  tone?: Hue;
  size?: "sm" | "lg";
  label?: string;
  /** Written value, e.g. « Rang 14 sur 32 ». Defaults to a percentage. */
  valueText?: string;
  /** On a `night` background (Focus mode). */
  night?: boolean;
  className?: string;
}

/** Progress drawn on the fil, in the section hue, always with its written value. */
export const Progress = ({
  value,
  tone = "patterns",
  size = "sm",
  label,
  valueText,
  night = false,
  className,
}: ProgressProps) => {
  const [ref, width] = useWidth<HTMLDivElement>();
  const f = FIL[size];
  const d = filPath(width, size);
  const v = Math.min(1, Math.max(0, value));
  return (
    <BaseProgress.Root
      value={v}
      max={1}
      format={{ style: "percent" }}
      getAriaValueText={valueText ? () => valueText : undefined}
      className={className ? `${styles.progress} ${className}` : styles.progress}
      data-hue={tone}
      data-night={night || undefined}
    >
      {(label ?? valueText) !== undefined && (
        <div className={styles.legend}>
          <BaseProgress.Label>{label}</BaseProgress.Label>
          <BaseProgress.Value className={styles.value}>
            {(formatted) => valueText ?? formatted}
          </BaseProgress.Value>
        </div>
      )}
      <BaseProgress.Track ref={ref} className={styles.fil} style={{ height: f.height }}>
        {d && (
          <svg width={width} height={f.height} aria-hidden="true" focusable="false">
            <path d={d} pathLength={100} className={styles.rest} strokeWidth={f.track} />
            {v > 0 && (
              <path
                d={d}
                pathLength={100}
                className={styles.done}
                strokeWidth={f.stroke}
                strokeDasharray={`${v * 100} 100`}
              />
            )}
          </svg>
        )}
      </BaseProgress.Track>
    </BaseProgress.Root>
  );
};

export interface FilProps {
  size?: FilSize;
  /** A solid token (`var(--primary)`, `var(--primary-strong)`, `var(--line-strong)`); defaults to currentColor. */
  color?: string;
  className?: string;
}

/** Decorative fil spanning its container. Never under text, one fil motif per screen. */
export const Fil = ({ size = "decor", color, className }: FilProps) => {
  const [ref, width] = useWidth<HTMLDivElement>();
  const f = FIL[size];
  const d = filPath(width, size);
  return (
    <div
      ref={ref}
      className={className ? `${styles.fil} ${className}` : styles.fil}
      aria-hidden="true"
      style={{ height: f.height, color }}
    >
      {d && (
        <svg width={width} height={f.height} focusable="false">
          <path d={d} className={styles.decor} strokeWidth={f.stroke} />
        </svg>
      )}
    </div>
  );
};
