import type { BrandId, ColorwayId, YarnListItem } from "@woolywonders/core";

import { Remaining } from "@woolywonders/core";
import { Array, Option } from "effect";

import type { SkeinJson } from "#/features/stash/services/stash-service.ts";

// Skeins of one colorway sharing a dye lot. `key` is the dye lot, or "" for
// skeins without one, which `ShortText` keeps from clashing with a real lot.
export interface DyeLotGroup {
  readonly key: string;
  readonly dyeLot: Option.Option<string>;
  readonly skeins: ReadonlyArray<SkeinJson>;
  // Sum of the remaining percentages, 250 for two and a half skeins.
  readonly total: number;
}

export interface ColorwayGroup {
  readonly colorway: SkeinJson["colorway"];
  readonly yarnName: string;
  readonly brandId: BrandId | undefined;
  readonly brandName: string;
  readonly dyeLots: ReadonlyArray<DyeLotGroup>;
  readonly skeinCount: number;
  readonly total: number;
}

export const dyeLotKey = (dyeLot: Option.Option<string>) => Option.getOrElse(dyeLot, () => "");

const sumRemaining = (skeins: ReadonlyArray<SkeinJson>) =>
  skeins.reduce((total, skein) => total + skein.remaining, 0);

const compare = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

// Colorways ordered by brand, yarn then name, their dye lots by number with
// the skeins without one last, and skeins in the order they were added
// (ids are UUIDv7), so a skein keeps its place when its remaining changes.
export function groupStash(
  skeins: ReadonlyArray<SkeinJson>,
  yarns: ReadonlyArray<typeof YarnListItem.Type>,
): ReadonlyArray<ColorwayGroup> {
  const yarnsById = new Map(yarns.map((item) => [item.yarn.id, item]));
  const byColorway = Array.groupBy(skeins, (skein) => skein.colorwayId);

  const groups = Object.values(byColorway).map((colorwaySkeins): ColorwayGroup => {
    const [{ colorway }] = colorwaySkeins;
    const yarn = yarnsById.get(colorway.yarnId);
    const byLot = Array.groupBy(colorwaySkeins, (skein) => dyeLotKey(skein.dyeLot));
    const dyeLots = Object.entries(byLot)
      .map(([key, lotSkeins]) => ({
        key,
        dyeLot: lotSkeins[0].dyeLot,
        skeins: lotSkeins.toSorted((a, b) => compare(a.id, b.id)),
        total: sumRemaining(lotSkeins),
      }))
      .toSorted((a, b) => (a.key === "" ? 1 : b.key === "" ? -1 : compare(a.key, b.key)));
    return {
      colorway,
      yarnName: yarn?.yarn.name ?? "",
      brandId: yarn?.yarn.brandId,
      brandName: yarn?.brandName ?? "",
      dyeLots,
      skeinCount: colorwaySkeins.length,
      total: sumRemaining(colorwaySkeins),
    };
  });

  return groups.toSorted(
    (a, b) =>
      compare(a.brandName, b.brandName) ||
      compare(a.yarnName, b.yarnName) ||
      compare(a.colorway.name, b.colorway.name),
  );
}

// Matches the colorway, yarn or brand name, within the chosen brands if any.
export function filterGroups(
  groups: ReadonlyArray<ColorwayGroup>,
  filter: { query: string; brandIds: ReadonlySet<ColorwayGroup["brandId"]> },
): ReadonlyArray<ColorwayGroup> {
  const term = filter.query.trim().toLocaleLowerCase();
  return groups.filter(
    (group) =>
      (filter.brandIds.size === 0 || filter.brandIds.has(group.brandId)) &&
      [group.colorway.name, group.yarnName, group.brandName].some((name) =>
        name.toLocaleLowerCase().includes(term),
      ),
  );
}

export const findDyeLot = (
  groups: ReadonlyArray<ColorwayGroup>,
  colorwayId: ColorwayId | undefined,
  key: string | undefined,
) => {
  const group = groups.find(({ colorway }) => colorway.id === colorwayId);
  const dyeLot = group?.dyeLots.find((lot) => lot.key === key);
  return group && dyeLot ? { group, dyeLot } : undefined;
};

// 375 → 3 full skeins and 75 %, as "3 skeins + 75 %".
export const splitTotal = (total: number) => ({
  skeins: Math.floor(total / 100),
  percent: total % 100,
});

// Every remaining value, from nearly used up to a full skein.
export const remainingValues = Remaining.literals.toSorted((a, b) => a - b);
