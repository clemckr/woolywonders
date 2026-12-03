import type { ReactNode, SVGProps } from "react";

import {
  ArrowDown,
  ArrowUp,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileText,
  Handbag,
  Heart,
  Info,
  LibraryBig,
  LogOut,
  Minus,
  OctagonX,
  Package,
  PencilLine,
  Play,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  TriangleAlert,
  User,
  X,
} from "lucide-react";

// For icons lucide doesn't have. 24px grid, round caps and joins, currentColor.
const custom = (children: ReactNode) => (props: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 24 24" {...props}>
    {children}
  </svg>
);

const ICONS = {
  yarn: custom(
    <>
      <circle cx="11" cy="11" r="7.5" />
      <path d="M4.6 8.2c3.6 1.6 8.8 1.8 13.2.2" />
      <path d="M3.8 12.6c4.4 1.8 9.6 1.6 14.2-.6" />
      <path d="M9.2 3.8c-2.2 4.6-1.8 10.6 1.6 14.6" />
      <path d="M16.3 16.3c1.6 1.6 2.4 3.4 4.7 3.9" />
    </>,
  ),
  crochet: custom(
    <>
      <path d="M4.5 19.5L15.2 8.8" />
      <path d="M15.2 8.8c1.9-1.9 2.6-4 1.3-5-1.2-.9-2.9 0-3.1 1.6" />
    </>,
  ),
  pattern: FileText,
  project: Handbag,
  camera: Camera,
  plus: Plus,
  minus: Minus,
  check: Check,
  warning: TriangleAlert,
  error: OctagonX,
  info: Info,
  heart: Heart,
  search: Search,
  "chevron-left": ChevronLeft,
  "chevron-right": ChevronRight,
  "chevron-down": ChevronDown,
  filters: SlidersHorizontal,
  catalog: LibraryBig,
  manual: PencilLine,
  edit: PencilLine,
  delete: Trash2,
  focus: Eye,
  stash: Package,
  play: Play,
  close: X,
  "move-up": ArrowUp,
  "move-down": ArrowDown,
  reset: RotateCcw,
  account: User,
  "sign-out": LogOut,
};

export type IconName = keyof typeof ICONS;

export interface IconProps {
  name: IconName;
  size?: number;
  /** Fills the shape (e.g. `heart` when in the wishlist). */
  filled?: boolean;
  /** Accessible name; without it the icon is decorative. */
  title?: string;
  className?: string;
}

export const Icon = ({ name, size = 24, filled = false, title, className }: IconProps) => {
  const Svg = ICONS[name];
  return (
    <Svg
      className={className}
      width={size}
      height={size}
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      style={{ flex: "none", display: "block" }}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    />
  );
};
