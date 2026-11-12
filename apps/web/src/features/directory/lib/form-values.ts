import { ColorFamily, Composition, Fiber } from "@woolywonders/core";
import { Option, Schema } from "effect";

// Stands in for a colorway without an exact color.
export const colorFamilyColors: Record<typeof ColorFamily.Type, string> = {
  white: "#fafaf7",
  gray: "#9a958c",
  black: "#211f1c",
  brown: "#7a5236",
  red: "#c0392b",
  pink: "#e4a5b8",
  orange: "#e08a3c",
  yellow: "#e8c547",
  green: "#6f9a5b",
  blue: "#3f6fb5",
  purple: "#7f57b3",
  multicolor: "conic-gradient(#c0392b, #e8c547, #6f9a5b, #3f6fb5, #7f57b3, #c0392b)",
};

type FiberNames = Record<typeof Fiber.Type, string>;

// "70 % mohair, 30 % silk", as the yarn detail shows it.
export const formatComposition = (
  fibers: typeof Composition.Type,
  fiberNames: FiberNames,
  locale: string | undefined,
) => {
  const percent = new Intl.NumberFormat(locale, { style: "percent" });
  return fibers
    .map(({ fiber, percentage }) => `${percent.format(percentage / 100)} ${fiberNames[fiber]}`)
    .join(", ");
};

// Reads back what `formatComposition` writes, also accepting "mohair 70%",
// English fiber keys and `+` or `/` between fibers. `None` when a part is not
// a known fiber with its percentage, or the fibers do not add up to 100%.
export const parseComposition = (text: string, fiberNames: FiberNames) => {
  const fibersByName = new Map<string, typeof Fiber.Type>(
    Fiber.literals.flatMap((fiber) => [
      [fiber, fiber],
      [fiberNames[fiber].toLocaleLowerCase(), fiber],
    ]),
  );
  const fibers = text.split(/[,+/]/).map((part) => {
    const match =
      /^\s*(?<percentage>\d+)\s*%\s*(?<name>.+?)\s*$/u.exec(part) ??
      /^\s*(?<name>.+?)\s+(?<percentage>\d+)\s*%\s*$/u.exec(part);
    return {
      fiber: fibersByName.get(match?.groups?.name?.toLocaleLowerCase() ?? ""),
      percentage: Number(match?.groups?.percentage),
    };
  });
  return Schema.decodeUnknownOption(Composition)(fibers);
};

export const toRgb = (code: string) =>
  [1, 3, 5].map((start) => parseInt(code.slice(start, start + 2), 16));

// The API files each colorway under a color family, which the form does not
// ask for. ponytail: nearest color family, never "multicolor"; add a color
// family picker if users need to correct it.
export const colorFamilyFromExactColor = (exactColor: string): typeof ColorFamily.Type => {
  const [r = 0, g = 0, b = 0] = toRgb(exactColor);
  let nearest: typeof ColorFamily.Type = "gray";
  let nearestDistance = Infinity;
  for (const colorFamily of ColorFamily.literals) {
    const fallback = colorFamilyColors[colorFamily];
    if (!fallback.startsWith("#")) continue;
    const [fr = 0, fg = 0, fb = 0] = toRgb(fallback);
    // "Redmean" weights, closer to perceived differences than plain RGB.
    const redMean = (r + fr) / 2;
    const distance =
      (2 + redMean / 256) * (r - fr) ** 2 +
      4 * (g - fg) ** 2 +
      (2 + (255 - redMean) / 256) * (b - fb) ** 2;
    if (distance < nearestDistance) {
      nearest = colorFamily;
      nearestDistance = distance;
    }
  }
  return nearest;
};

export const optionalNumber = (value: string) =>
  value.trim() === "" ? Option.none() : Option.some(Number(value));
