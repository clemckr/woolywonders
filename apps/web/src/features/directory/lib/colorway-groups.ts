import { ColorFamily } from "@woolywonders/core";
import { Array, Option } from "effect";

import { toRgb } from "#/features/directory/lib/form-values.ts";

// A colorway, or a list row's color chip, which has no name.
interface Shade {
  readonly colorFamily: typeof ColorFamily.Type;
  readonly exactColor: Option.Option<string>;
  readonly name?: string;
}

// Perceived brightness, 0 for black to 255 for white.
const lightness = (exactColor: string) => {
  const [r = 0, g = 0, b = 0] = toRgb(exactColor);
  return 0.299 * r + 0.587 * g + 0.114 * b;
};

const byName = (a: Shade, b: Shade) =>
  (a.name ?? "").localeCompare(b.name ?? "", undefined, { numeric: true });

// Lightest to darkest exact color, then the colorways without one by name.
const byShade = (a: Shade, b: Shade) =>
  Option.isSome(a.exactColor) && Option.isSome(b.exactColor)
    ? lightness(b.exactColor.value) - lightness(a.exactColor.value) || byName(a, b)
    : Option.isSome(a.exactColor)
      ? -1
      : Option.isSome(b.exactColor)
        ? 1
        : byName(a, b);

// The color families present, in `ColorFamily` order, each with its colorways.
export function groupByColorFamily<C extends Shade>(colorways: ReadonlyArray<C>) {
  const byFamily = Array.groupBy(colorways, (colorway) => colorway.colorFamily);
  return ColorFamily.literals.flatMap((colorFamily) => {
    const members = byFamily[colorFamily];
    return members ? [{ colorFamily, colorways: members.toSorted(byShade) }] : [];
  });
}
