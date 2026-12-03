import type { Colorway } from "@woolywonders/core";

import { ColorwayId, Skein, SkeinId, UserId, Wish, WishId, YarnId } from "@woolywonders/core";
import { DateTime, Effect, Layer, Option, Schema } from "effect";
import { FetchHttpClient } from "effect/http";

import { WishlistService } from "./wishlist-service.ts";

const now = DateTime.nowUnsafe();
const userId = UserId.make("user-1");
const colorway: typeof Colorway.json.Type = {
  id: ColorwayId.make("019a1200-0000-7000-8000-000000000001"),
  yarnId: YarnId.make("019a1200-0000-7000-8000-000000000000"),
  name: "Sky",
  colorFamily: "blue",
  exactColor: Option.none(),
  coverPhoto: Option.none(),
  photos: [],
  notes: Option.none(),
  coverPhotoFromCatalog: false,
  photosFromCatalog: false,
  createdAt: now,
  updatedAt: now,
};
const wish: typeof Wish.json.Type = {
  id: WishId.make("019a1200-0000-7000-8000-000000000002"),
  userId,
  colorwayId: colorway.id,
  quantity: 4,
  colorway,
  createdAt: now,
  updatedAt: now,
};
const skein = Schema.encodeSync(Skein.json)({
  id: SkeinId.make("019a1200-0000-7000-8000-000000000003"),
  userId,
  colorwayId: colorway.id,
  remaining: 100,
  dyeLot: Option.some("6014"),
  notes: Option.none(),
  colorway,
  createdAt: now,
  updatedAt: now,
});

// Buys `count` skeins of a wish for 4, returning the requests sent.
const wishRequests = async (count: number) => {
  const sent: Array<string> = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const { pathname } = new URL(request.url);
    const body = request.body ? JSON.parse(await request.text()) : undefined;
    if (pathname === "/api/skeins/batch") {
      const [lot] = body.lots;
      sent.push(`${request.method} ${pathname} lots=${body.lots.length} count=${lot.count}`);
      return Response.json(
        Array.from({ length: lot.count }, () => skein),
        { status: 201 },
      );
    }
    sent.push(`${request.method} ${pathname} ${body ? JSON.stringify(body) : ""}`.trim());
    return request.method === "DELETE"
      ? new Response(null, { status: 204 })
      : Response.json(Schema.encodeSync(Wish.json)({ ...wish, quantity: 1 }));
  };
  await WishlistService.use((wishlist) => wishlist.buy({ wish, dyeLot: "6014", count })).pipe(
    // oxlint-disable-next-line effecttsgo/strict-effect-provide
    Effect.provide(
      WishlistService.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fetch))),
    ),
    Effect.runPromise,
  );
  return sent;
};

test("buying part of a wish lowers its quantity, buying all of it removes it", async () => {
  expect(await wishRequests(3)).toEqual([
    "POST /api/skeins/batch lots=1 count=3",
    `PUT /api/wishes/${wish.id} {"quantity":1}`,
  ]);
  expect(await wishRequests(4)).toEqual([
    "POST /api/skeins/batch lots=1 count=4",
    `DELETE /api/wishes/${wish.id}`,
  ]);
});
