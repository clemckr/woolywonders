import type { ReactNode } from "react";

import { Tabs as BaseTabs } from "@base-ui/react/tabs";

import styles from "./tabs.module.css";

export interface TabsProps {
  items: ReadonlyArray<{ id: string; label: ReactNode; count?: number }>;
  value?: string;
  defaultValue?: string;
  onValueChange?: (id: string) => void;
  /** Accessible name of the tab list. */
  label: string;
  /** `<TabPanel value="…">` elements, if the tabs drive panels. */
  children?: ReactNode;
  className?: string;
}

export const Tabs = ({
  items,
  value,
  defaultValue = items[0]?.id,
  onValueChange,
  label,
  children,
  className,
}: TabsProps) => (
  <BaseTabs.Root
    value={value}
    defaultValue={defaultValue}
    onValueChange={(id: string) => onValueChange?.(id)}
    className={className ? `${styles.root} ${className}` : styles.root}
  >
    <BaseTabs.List className={styles.list} aria-label={label}>
      {items.map((item) => (
        <BaseTabs.Tab key={item.id} value={item.id} className={styles.tab}>
          {item.label}
          {item.count !== undefined && <span className={styles.count}>{item.count}</span>}
        </BaseTabs.Tab>
      ))}
    </BaseTabs.List>
    {children}
  </BaseTabs.Root>
);

export const TabPanel = BaseTabs.Panel;
