import { Option } from "effect";

import fr from "@/assets/i18n/fr.json";

import { colorFamilyFromExactColor, formatComposition, parseComposition } from "./form-values.ts";

const fibers = [
  { fiber: "mohair", percentage: 70 },
  { fiber: "silk", percentage: 30 },
] as const;

test("reads back formatted compositions and common spellings", () => {
  const text = formatComposition(fibers, fr.directory.fibers, "fr");
  expect(Option.getOrThrow(parseComposition(text, fr.directory.fibers))).toEqual(fibers);
  expect(Option.getOrThrow(parseComposition("Mohair 70% + silk 30%", fr.directory.fibers))).toEqual(
    fibers,
  );
});

test("rejects unknown fibers and totals other than 100%", () => {
  expect(Option.isNone(parseComposition("100 % taupe", fr.directory.fibers))).toBe(true);
  expect(Option.isNone(parseComposition("70 % mohair", fr.directory.fibers))).toBe(true);
  expect(Option.isNone(parseComposition("mohair", fr.directory.fibers))).toBe(true);
});

test("files an exact color under its nearest color family", () => {
  expect(colorFamilyFromExactColor("#efe7d6")).toBe("white");
  expect(colorFamilyFromExactColor("#6b7fa6")).toBe("blue");
  expect(colorFamilyFromExactColor("#000000")).toBe("black");
});
