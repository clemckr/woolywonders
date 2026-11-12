import type { Remaining } from "@woolywonders/core";

import { BrandId, ColorwayId, SkeinId, UserId, YarnId } from "@woolywonders/core";
import { DateTime, Option } from "effect";

import type { SkeinJson } from "#/features/stash/services/stash-service.ts";

import { filterGroups, groupStash, splitTotal } from "./stash-groups.ts";

const now = DateTime.nowUnsafe();
const yarnId = YarnId.make("019a1200-0000-7000-8000-000000000000");
const brandId = BrandId.make("019a1200-0000-7000-8000-0000000000b0");

const colorway = (id: string, name: string): SkeinJson["colorway"] => ({
  id: ColorwayId.make(`019a1200-0000-7000-8000-0000000000${id}`),
  yarnId,
  name,
  colorFamily: "white",
  exactColor: Option.none(),
  coverPhoto: Option.none(),
  photos: [],
  notes: Option.none(),
  coverPhotoFromCatalog: false,
  photosFromCatalog: false,
  createdAt: now,
  updatedAt: now,
});

const ecru = colorway("c1", "Ecru");
const blanc = colorway("c2", "Blanc");

let next = 0;
const skein = (
  of: SkeinJson["colorway"],
  remaining: typeof Remaining.Type,
  dyeLot?: string,
): SkeinJson => ({
  id: SkeinId.make(`019a1200-0000-7000-8000-${String(next++).padStart(12, "0")}`),
  userId: UserId.make("user"),
  colorwayId: of.id,
  remaining,
  dyeLot: Option.fromUndefinedOr(dyeLot),
  notes: Option.none(),
  colorway: of,
  createdAt: now,
  updatedAt: now,
});

const yarns = [
  {
    yarn: {
      id: yarnId,
      userId: UserId.make("user"),
      brandId,
      name: "Phil Coton 3",
      hookSizeMm: 3,
      weight: "superFine" as const,
      weightGrams: Option.none(),
      lengthMeters: Option.none(),
      composition: Option.none(),
      coverPhoto: Option.none(),
      notes: Option.none(),
      coverPhotoFromCatalog: false,
      createdAt: now,
      updatedAt: now,
    },
    brandName: "Phildar",
    colorwayCount: 2,
    colorChips: [],
    skeinCount: 0,
    matchedColorwayIds: [],
  },
];

test("groups skeins by colorway then dye lot, with their totals", () => {
  // Listed newest first, like the API.
  const skeins = [
    skein(blanc, 100),
    skein(ecru, 25, "4602"),
    skein(ecru, 100, "4521"),
    skein(ecru, 50, "10"),
    skein(ecru, 100),
    skein(ecru, 90, "4521"),
  ].toReversed();
  const [first, second] = groupStash(skeins, yarns);

  expect(first?.colorway.name).toBe("Blanc");
  expect(second).toMatchObject({ yarnName: "Phil Coton 3", skeinCount: 5, total: 365 });
  // Numeric order, then the skeins without a dye lot.
  expect(second?.dyeLots.map((lot) => lot.key)).toEqual(["10", "4521", "4602", ""]);
  // In the order they were added.
  expect(second?.dyeLots[1]?.skeins.map(({ remaining }) => remaining)).toEqual([100, 90]);

  expect(splitTotal(365)).toEqual({ skeins: 3, percent: 65 });
  expect(splitTotal(75)).toEqual({ skeins: 0, percent: 75 });

  const groups = groupStash(skeins, yarns);
  expect(filterGroups(groups, { query: " ECR", brandIds: new Set() })).toHaveLength(1);
  expect(filterGroups(groups, { query: "phildar", brandIds: new Set([brandId]) })).toHaveLength(2);
  expect(filterGroups(groups, { query: "", brandIds: new Set([undefined]) })).toHaveLength(0);
});
