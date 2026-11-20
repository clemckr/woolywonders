import type { Entry } from "./completion.ts";

import { complete, matchesOf, typedFragment } from "./completion.ts";

const entries: ReadonlyArray<Entry> = [
  { insert: "sc", meaning: "" },
  { insert: "sl st", meaning: "" },
  { insert: "sc2tog", meaning: "" },
  { insert: "around", meaning: "", attaches: true },
  { insert: "() x 6", meaning: "", caretOffset: 1 },
  { insert: "change to A", meaning: "" },
];
const entry = (insert: string) => entries.find((each) => each.insert === insert)!;
const at = (text: string) => ({ text, caret: text.length });

test("the fragment being typed spans spaces but not items", () => {
  expect(typedFragment("sc 6, change t", entries)).toBe("change t");
  expect(typedFragment("6 s", entries)).toBe("s");
  expect(typedFragment("(sc, SL", entries)).toBe("SL");
  expect(typedFragment("sc ", entries)).toBe("");
  expect(matchesOf("6 s", entries).map((each) => each.insert)).toEqual(["sc", "sl st", "sc2tog"]);
});

test("completing replaces the fragment and ends the entry with a space", () => {
  expect(complete(at("s"), entry("sc"), entries)).toEqual({ text: "sc ", caret: 3 });
  expect(complete(at("sc 6, change t"), entry("change to A"), entries).text).toBe(
    "sc 6, change to A ",
  );
});

test("a stitch follows its count, a placement its stitch, anything else a comma", () => {
  expect(complete(at("6 "), entry("sc"), entries).text).toBe("6 sc ");
  expect(complete(at("inc "), entry("around"), entries).text).toBe("inc around ");
  expect(complete(at("sc 6 "), entry("sl st"), entries).text).toBe("sc 6, sl st ");
});

test("a group opens with the caret between its brackets, and fills without a space", () => {
  const group = complete(at("sc, "), entry("() x 6"), entries);
  expect(group).toEqual({ text: "sc, () x 6", caret: 5 });
  expect(complete(group, entry("sc"), entries)).toEqual({ text: "sc, (sc) x 6", caret: 7 });
});
