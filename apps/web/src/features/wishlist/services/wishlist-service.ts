import type { ColorwayId, Wish } from "@woolywonders/core";

import { MAX_PAGE_LIMIT } from "@woolywonders/core";
import { Context, Effect, Layer, Option } from "effect";

import type { SkeinJson } from "#/features/stash/services/stash-service.ts";

import { StashService } from "#/features/stash/services/stash-service.ts";
import { ApiClient } from "#/lib/api-client.ts";

export type WishJson = typeof Wish.json.Type;

// The signed-in user's wishes through the `/api/wishes` endpoints, and their
// purchase into the stash. Failures keep their API error's tag, e.g.
// `WishAlreadyExists`.
export class WishlistService extends Context.Service<WishlistService>()(
  "woolywonders/web/features/wishlist/WishlistService",
  {
    make: Effect.gen(function* () {
      const api = yield* ApiClient;
      const stash = yield* StashService;

      // Every page, since the summary needs the whole wishlist. The owner's
      // colorways cap it.
      const listWishes = Effect.gen(function* () {
        const wishes: Array<WishJson> = [];
        let total = Infinity;
        while (wishes.length < total) {
          const page = yield* api.wishes.list({
            query: { limit: MAX_PAGE_LIMIT, offset: wishes.length },
          });
          if (page.items.length === 0) break;
          wishes.push(...page.items);
          total = page.total;
        }
        return wishes;
      });

      const addWish = (input: { colorwayId: ColorwayId; quantity: number }) =>
        api.wishes.create({ payload: input });

      const setQuantity = (wish: WishJson, quantity: number) =>
        api.wishes.update({ params: { id: wish.id }, payload: { quantity } });

      const removeWish = (wish: WishJson) => api.wishes.remove({ params: { id: wish.id } });

      // Undoes a removal or a purchase. The wish comes back with a new id.
      const restoreWish = ({ colorwayId, quantity }: WishJson) => addWish({ colorwayId, quantity });

      // Adds `count` full skeins of the wished colorway, then lowers the wish
      // by as many, dropping it once all are bought. A failure deletes the
      // skeins again, so retrying does not add them twice.
      const buy = Effect.fnUntraced(function* (input: {
        wish: WishJson;
        dyeLot: string;
        count: number;
      }) {
        const added = yield* stash.addSkeins({
          colorwayId: input.wish.colorwayId,
          remaining: 100,
          lots: [{ dyeLot: Option.some(input.dyeLot), count: input.count }],
        });
        const left = input.wish.quantity - input.count;
        yield* (left > 0 ? setQuantity(input.wish, left) : removeWish(input.wish)).pipe(
          Effect.onError(() => stash.removeSkeins(added.map(({ id }) => id)).pipe(Effect.ignore)),
        );
        return added;
      });

      // A partial purchase kept the wish, so only its quantity comes back.
      const undoBuy = (input: { wish: WishJson; added: ReadonlyArray<SkeinJson> }) =>
        Effect.all(
          [
            stash.removeSkeins(input.added.map(({ id }) => id)),
            input.added.length < input.wish.quantity
              ? setQuantity(input.wish, input.wish.quantity)
              : restoreWish(input.wish),
          ],
          { concurrency: 2, discard: true },
        );

      return { listWishes, addWish, setQuantity, removeWish, restoreWish, buy, undoBuy };
    }),
  },
) {
  static readonly layer = Layer.effect(WishlistService, WishlistService.make).pipe(
    Layer.provide([ApiClient.layer, StashService.layer]),
  );
}
