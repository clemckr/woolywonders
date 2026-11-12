import type { Colorway, ColorwayId, Remaining, Skein, SkeinId } from "@woolywonders/core";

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

const firstPage = { limit: MAX_PAGE_LIMIT, offset: 0 };

// The signed-in user's skeins through the `/api/skeins` endpoints.
// Failures keep their API error's tag, e.g. `SkeinLimitReached`.
export class StashService extends Context.Service<StashService>()(
  "woolywonders/web/features/stash/StashService",
  {
    make: Effect.gen(function* () {
      const api = yield* ApiClient;

      // Every page, since groups and totals need the whole stash.
      // MAX_SKEINS_PER_USER caps it at 10 requests.
      const listSkeins = Effect.gen(function* () {
        const skeins: Array<SkeinJson> = [];
        let total = Infinity;
        while (skeins.length < total) {
          const page = yield* api.skeins.list({
            query: { limit: MAX_PAGE_LIMIT, offset: skeins.length },
          });
          if (page.items.length === 0) break;
          skeins.push(...page.items);
          total = page.total;
        }
        return skeins;
      });

      // ponytail: one request per yarn, over the first page of yarns and of
      // their colorways; add a cross-yarn colorway endpoint if it gets slow.
      const listColorwayChoices = Effect.gen(function* () {
        const { items: yarns } = yield* api.yarns.list({ query: firstPage });
        const choices = yield* Effect.forEach(
          yarns,
          ({ yarn, brandName }) =>
            api.colorways.list({ query: { yarnId: yarn.id, ...firstPage } }).pipe(
              Effect.map(({ items }) =>
                items.map((colorway): ColorwayChoice => ({
                  colorway,
                  yarnName: yarn.name,
                  brandName,
                })),
              ),
            ),
          { concurrency: 4 },
        );
        return choices.flat();
      });

      const removeSkeins = (ids: ReadonlyArray<SkeinId>) =>
        Effect.forEach(ids, (id) => api.skeins.remove({ params: { id } }), {
          concurrency: 4,
          discard: true,
        });

      // Creates `count` identical skeins. A failure deletes the ones already
      // created, so retrying does not add them twice.
      const addSkeins = Effect.fnUntraced(function* (input: {
        colorwayId: ColorwayId;
        dyeLot: Option.Option<string>;
        remaining: typeof Remaining.Type;
        count: number;
      }) {
        const { count, ...skein } = input;
        const created: Array<SkeinJson> = [];
        return yield* Effect.forEach(Array.from({ length: count }), () =>
          api.skeins
            .create({ payload: { ...skein, notes: Option.none() } })
            .pipe(Effect.tap((saved) => Effect.sync(() => created.push(saved)))),
        ).pipe(Effect.onError(() => removeSkeins(created.map(({ id }) => id)).pipe(Effect.ignore)));
      });

      const setRemaining = (skein: SkeinJson, remaining: typeof Remaining.Type) =>
        api.skeins.update({
          params: { id: skein.id },
          payload: { remaining, dyeLot: skein.dyeLot, notes: skein.notes },
        });

      // Undoes a removal. The skeins come back with new ids.
      const restoreSkeins = (skeins: ReadonlyArray<SkeinJson>) =>
        Effect.forEach(skeins, ({ colorwayId, remaining, dyeLot, notes }) =>
          api.skeins.create({ payload: { colorwayId, remaining, dyeLot, notes } }),
        );

      return {
        listSkeins,
        listColorwayChoices,
        addSkeins,
        setRemaining,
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
