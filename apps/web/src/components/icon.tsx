import type { ReactNode, SVGProps } from "react";

import {
  ArrowDown,
  ArrowUp,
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
  laine: custom(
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
  projet: Handbag,
  plus: Plus,
  moins: Minus,
  check: Check,
  alerte: TriangleAlert,
  erreur: OctagonX,
  info: Info,
  coeur: Heart,
  recherche: Search,
  "chevron-gauche": ChevronLeft,
  "chevron-droite": ChevronRight,
  "chevron-bas": ChevronDown,
  filtres: SlidersHorizontal,
  catalogue: LibraryBig,
  "a-la-main": PencilLine,
  focus: Eye,
  stock: Package,
  lecture: Play,
  fermer: X,
  monter: ArrowUp,
  descendre: ArrowDown,
  "remise-a-zero": RotateCcw,
  compte: User,
  deconnexion: LogOut,
};

export type IconName = keyof typeof ICONS;

export interface IconProps {
  name: IconName;
  size?: number;
  /** Fills the shape (e.g. `coeur` when in the wishlist). */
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
