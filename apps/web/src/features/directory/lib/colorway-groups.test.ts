import type { Colorway } from "@woolywonders/core";

import { ColorwayId, YarnId } from "@woolywonders/core";
import { DateTime, Option } from "effect";

import { groupByColorFamily } from "./colorway-groups.ts";

const now = DateTime.nowUnsafe();

const colorway = (
  name: string,
  colorFamily: (typeof Colorway.json.Type)["colorFamily"],
  exactColor?: string,
): typeof Colorway.json.Type => ({
  id: ColorwayId.make(crypto.randomUUID()),
  yarnId: YarnId.make("019a1200-0000-7000-8000-000000000000"),
  name,
  colorFamily,
  exactColor: Option.fromNullishOr(exactColor),
  coverPhoto: Option.none(),
  photos: [],
  notes: Option.none(),
  coverPhotoFromCatalog: false,
  photosFromCatalog: false,
  createdAt: now,
  updatedAt: now,
});

test("groups by color family in its order, lightest shade first, then by name", () => {
  const groups = groupByColorFamily([
    colorway("Navy", "blue", "#1f2a5c"),
    colorway("Rose 10", "pink"),
    colorway("Sky", "blue", "#a8c8f0"),
    colorway("Rose 9", "pink"),
    colorway("Denim", "blue"),
  ]);
  expect(
    groups.map(({ colorFamily, colorways }) => [colorFamily, colorways.map((c) => c.name)]),
  ).toEqual([
    ["pink", ["Rose 9", "Rose 10"]],
    ["blue", ["Sky", "Navy", "Denim"]],
  ]);
});
