import type { YarnListItem } from "@woolywonders/core";
import type { ReactNode } from "react";

import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { Icon } from "#/components/icon.tsx";
import { YarnPhoto } from "#/features/directory/components/yarn-card.tsx";

import { shadeOf } from "./add-skeins-dialog.tsx";
import styles from "./yarn-group.module.css";

interface YarnGroupProps {
  item: typeof YarnListItem.Type | undefined;
  yarnName: string;
  brandName: string;
  /** The group's colorways, drawn as a row of shades. */
  colorways: ReadonlyArray<Parameters<typeof shadeOf>[0]>;
  children: ReactNode;
}

/** A yarn's cards under a ruled heading, closed by default, like a shelf label. */
export const YarnGroup = ({ item, yarnName, brandName, colorways, children }: YarnGroupProps) => {
  const { t } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  return (
    <section className={styles.group} aria-label={yarnName}>
      <h2 className={styles.heading}>
        <button
          type="button"
          className={styles.toggle}
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded(!expanded)}
        >
          {item && (
            <span className={styles.thumb} aria-hidden="true">
              <YarnPhoto item={item} />
            </span>
          )}
          <span className={styles.title}>
            <span className={styles.name}>{yarnName}</span>
            <span className={styles.meta}>
              {`${brandName} · ${t("directory.colorwayCount", { count: colorways.length })}`}
            </span>
          </span>
          <span className={styles.shades} aria-hidden="true">
            {colorways.map((colorway, index) => (
              // oxlint-disable-next-line react/no-array-index-key
              <span key={index} style={{ background: shadeOf(colorway) }} />
            ))}
          </span>
          <Icon name="chevron-down" size={20} />
        </button>
      </h2>
      {/* Stays mounted while hidden, so an open editor survives a collapse. */}
      <div id={id} className={styles.cards} hidden={!expanded}>
        {children}
      </div>
    </section>
  );
};
