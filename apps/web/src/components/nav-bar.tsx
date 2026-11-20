import type { useRender as UseRender } from "@base-ui/react/use-render";
import type { ReactNode } from "react";

import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";

import type { IconName } from "#/components/icon.tsx";
import type { Hue } from "#/components/tag.tsx";

import { Icon } from "#/components/icon.tsx";

import styles from "./nav-bar.module.css";

export interface NavBarProps {
  /** Accessible name of the navigation landmark. */
  label: string;
  /** `bottom` on mobile (the consumer fixes it with the safe-area inset), `top` on large screens. */
  placement?: "bottom" | "top";
  /** `NavBarItem` elements. */
  children: ReactNode;
  className?: string;
}

export const NavBar = ({ label, placement = "bottom", children, className }: NavBarProps) => (
  <nav
    className={className ? `${styles.nav} ${className}` : styles.nav}
    data-placement={placement}
    aria-label={label}
  >
    <ul className={styles.list}>{children}</ul>
  </nav>
);

export interface NavBarItemProps extends UseRender.ComponentProps<"button"> {
  icon: IconName;
  label: string;
  /** The active item takes its section's colour. */
  hue?: Hue;
  badge?: number;
  /** For button items; a router link (`render={<Link to="/stash" />}`) sets `aria-current` itself. */
  active?: boolean;
  /** Rendered under the item, e.g. a submenu. */
  submenu?: ReactNode;
}

export const NavBarItem = ({
  render,
  icon,
  label,
  hue = "patterns",
  badge,
  active,
  submenu,
  ...props
}: NavBarItemProps) => {
  const element = useRender({
    defaultTagName: "button",
    render,
    props: mergeProps<"button">(
      {
        className: styles.item,
        "aria-current": active ? "page" : undefined,
        children: (
          <>
            <Icon name={icon} size={22} />
            <span className={styles.label}>{label}</span>
            {badge !== undefined && <span className={styles.badge}>{badge}</span>}
          </>
        ),
      },
      render ? {} : { type: "button" },
      props,
    ),
  });
  return (
    <li className={styles.cell} data-hue={hue}>
      {element}
      {submenu}
    </li>
  );
};
