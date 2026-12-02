import type { Colorway, ColorwayId, Page, Remaining, Skein, SkeinId } from "@woolywonders/core";

import { MAX_PAGE_LIMIT } from "@woolywonders/core";
import { Context, Effect, Layer, Option } from "effect";

import { ApiClient } from "#/lib/api-client.ts";

export type SkeinJson = typeof Skein.json.Type;

// A colorway the add form offers, with its yarn and brand for display.
export interface ColorwayChoice {
  readonly colorway: typeof Colorway.json.Type;
  readonly yarnName: string;
  readonly brandName: string;
}

// Every page of a list, one request per MAX_PAGE_LIMIT items.
const listAll = Effect.fnUntraced(function* <A, E, R>(
  list: (query: { limit: number; offset: number }) => Effect.Effect<Page<A>, E, R>,
) {
  const items: Array<A> = [];
  let total = Infinity;
  while (items.length < total) {
    const page = yield* list({ limit: MAX_PAGE_LIMIT, offset: items.length });
    if (page.items.length === 0) break;
    items.push(...page.items);
    total = page.total;
  }
  return items;
});

// The signed-in user's skeins through the `/api/skeins` endpoints.
// Failures keep their API error's tag, e.g. `SkeinLimitReached`.
export class StashService extends Context.Service<StashService>()(
  "woolywonders/web/features/stash/StashService",
  {
    make: Effect.gen(function* () {
      const api = yield* ApiClient;

      // Every page, since groups and totals need the whole stash.
      // MAX_SKEINS_PER_USER caps it at 10 requests.
      const listSkeins = listAll((query) => api.skeins.list({ query }));

      // Every Colorway of every Yarn, so that one chosen long ago is still
      // found: a request per 100 Yarns and per 100 Colorways.
      const listColorwayChoices = Effect.gen(function* () {
        const [yarns, colorways] = yield* Effect.all(
          [
            listAll((query) => api.yarns.list({ query })),
            listAll((query) => api.colorways.list({ query })),
          ],
          { concurrency: 2 },
        );
        const byId = new Map(yarns.map((row) => [row.yarn.id, row]));
        // A to Z, like the directory; the API lists the newest first.
        return colorways
          .flatMap((colorway): Array<ColorwayChoice> => {
            const row = byId.get(colorway.yarnId);
            return row ? [{ colorway, yarnName: row.yarn.name, brandName: row.brandName }] : [];
          })
          .toSorted((a, b) =>
            a.colorway.name.localeCompare(b.colorway.name, undefined, { numeric: true }),
          );
      });

      const removeSkeins = (ids: ReadonlyArray<SkeinId>) =>
        Effect.forEach(ids, (id) => api.skeins.remove({ params: { id } }), {
          concurrency: 4,
          discard: true,
        });

      // Creates `count` identical skeins in one request: all of them or none.
      const addSkeins = (input: {
        colorwayId: ColorwayId;
        dyeLot: Option.Option<string>;
        remaining: typeof Remaining.Type;
        count: number;
      }) => api.skeins.createMany({ payload: { ...input, notes: Option.none() } });

      const setRemaining = (skein: SkeinJson, remaining: typeof Remaining.Type) =>
        api.skeins.update({
          params: { id: skein.id },
          payload: { remaining, dyeLot: skein.dyeLot, notes: skein.notes },
        });

      // Moves skeins to another dye lot, or none: renames or merges a lot.
      const setDyeLot = (skeins: ReadonlyArray<SkeinJson>, dyeLot: Option.Option<string>) =>
        Effect.forEach(
          skeins,
          ({ id, remaining, notes }) =>
            api.skeins.update({ params: { id }, payload: { remaining, dyeLot, notes } }),
          { concurrency: 4, discard: true },
        );

      // Undoes a removal. The skeins come back with new ids.
      const restoreSkeins = (skeins: ReadonlyArray<SkeinJson>) =>
        Effect.forEach(
          skeins,
          ({ colorwayId, remaining, dyeLot, notes }) =>
            api.skeins.create({ payload: { colorwayId, remaining, dyeLot, notes } }),
          { concurrency: 4 },
        );

      return {
        listSkeins,
        listColorwayChoices,
        addSkeins,
        setRemaining,
        setDyeLot,
        removeSkeins,
        restoreSkeins,
      };
    }),
  },
) {
  static readonly layer = Layer.effect(StashService, StashService.make).pipe(
    Layer.provide(ApiClient.layer),
  );
}
