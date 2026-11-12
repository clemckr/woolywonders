import type { FullYarnPayload, YarnListParams } from "@woolywonders/core";

import { NodeHttpServer } from "@effect/platform-node";
import { PgClient } from "@effect/sql-pg";
import { assert, layer } from "@effect/vitest";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import {
  Api,
  BrandId,
  CatalogColorwayId,
  CatalogYarnId,
  ColorwayId,
  MAX_COLORWAYS_PER_YARN,
  MAX_PAGE_LIMIT,
  MAX_PHOTOS_PER_USER,
  MAX_TEXT_LENGTH,
  MAX_YARNS_PER_USER,
  PhotoId,
  YarnId,
} from "@woolywonders/core";
import { Config, ConfigProvider, Effect, Layer, Option, Result } from "effect";
import { Cookies, HttpClient, HttpClientRequest, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { SqlClient } from "effect/sql";
import sharp from "sharp";

import type { Mail } from "#/core/mailer/mailer-service.ts";

import { AllRoutes } from "#/core/http/http-server-layer.ts";
import { Mailer } from "#/core/mailer/mailer-service.ts";
import { Storage } from "#/core/storage/storage-service.ts";

// The whole app (better-auth, migrations, handlers) against a real Postgres.
const TestConfigLayer = Layer.unwrap(
  Effect.gen(function* () {
    const container = yield* Effect.acquireRelease(
      Effect.promise(() => new PostgreSqlContainer("postgres:18-alpine").start()),
      (started) => Effect.promise(() => started.stop()),
    );
    return ConfigProvider.layer(
      ConfigProvider.fromUnknown({
        DATABASE_URL: container.getConnectionUri(),
        BETTER_AUTH_SECRET: "integration-test-secret-integration-test",
      }),
    );
  }),
);

const sentMails: Array<Mail> = [];
const TestMailerLayer = Layer.succeed(
  Mailer,
  Mailer.of({ send: (mail) => Effect.sync(() => void sentMails.push(mail)) }),
);

// Object keys mapped to their content type.
const storedObjects = new Map<string, string>();
const TestStorageLayer = Layer.succeed(
  Storage,
  Storage.of({
    put: (key, _body, contentType) => Effect.sync(() => void storedObjects.set(key, contentType)),
    delete: (key) => Effect.sync(() => void storedObjects.delete(key)),
    deletePrefix: (prefix) =>
      Effect.sync(() => {
        for (const key of storedObjects.keys()) {
          if (key.startsWith(prefix)) storedObjects.delete(key);
        }
      }),
    url: (key) => `https://images.test/${key}`,
    check: Effect.void,
  }),
);

const TestServerLayer = HttpRouter.serve(AllRoutes, {
  disableListenLog: true,
  disableLogger: true,
}).pipe(
  // The app's database, for states the API cannot reach quickly.
  Layer.merge(PgClient.layerConfig({ url: Config.Redacted("DATABASE_URL") })),
  Layer.provideMerge(NodeHttpServer.layerTest),
  Layer.provide([TestConfigLayer, TestMailerLayer, TestStorageLayer]),
);

// Signs a new user up through better-auth, follows the verification email and
// returns their session cookie.
const signUpCookie = Effect.fn(function* (email: string) {
  const http = yield* HttpClient.HttpClient;
  const signUpResponse = yield* http.execute(
    HttpClientRequest.post("/api/auth/sign-up/email").pipe(
      HttpClientRequest.bodyJsonUnsafe({ email, password: "correct-horse-battery", name: email }),
    ),
  );
  assert.strictEqual(signUpResponse.status, 200);

  const mail = sentMails.find((sent) => sent.to === email);
  const token = /token=([^&"]+)/.exec(mail?.html ?? "")?.[1];
  const response = yield* http.get(`/api/auth/verify-email?token=${token}`);
  assert.strictEqual(response.status, 200);
  return Cookies.toCookieHeader(response.cookies);
});

// A typed client carrying a new user's session cookie.
const signUp = Effect.fn(function* (email: string) {
  const cookie = yield* signUpCookie(email);
  return yield* HttpApiClient.make(Api, {
    transformClient: HttpClient.mapRequest(HttpClientRequest.setHeader("cookie", cookie)),
  });
});

type Client = Effect.Success<ReturnType<typeof signUp>>;

const drops = { name: "Drops", notes: Option.none() } as const;

const merinoFields = {
  name: "Merino Extra Fine",
  hookSizeMm: 2.25,
  weight: "superFine",
  weightGrams: Option.some(12.5),
  lengthMeters: Option.none(),
  composition: Option.some([{ fiber: "merino", percentage: 100 }] as const),
  notes: Option.none(),
} as const;

const merino = (brandId: BrandId) => ({ brandId, ...merinoFields }) as const;

// A merino of `brandName` with `colorways`, saved at once.
const fullMerino = (
  brandName: string,
  colorways: (typeof FullYarnPayload.Type)["colorways"],
): typeof FullYarnPayload.Type => ({ ...merinoFields, brandName, colorways });

const offWhite = {
  name: "Off White",
  colorFamily: "white",
  exactColor: Option.some("#F5F0E6"),
  notes: Option.none(),
} as const;

// A brand and a yarn of it.
const createYarn = Effect.fn(function* (client: Client) {
  const brand = yield* client.brands.create({ payload: drops });
  return yield* client.yarns.create({ payload: merino(brand.id) });
});

// A colorway of a new yarn.
const createColorway = Effect.fn(function* (client: Client) {
  const yarn = yield* createYarn(client);
  return yield* client.colorways.create({ payload: { ...offWhite, yarnId: yarn.id } });
});

const png = new Uint8Array(
  await sharp({ create: { width: 8, height: 8, channels: 3, background: "#fff" } })
    .png()
    .toBuffer(),
);

const photoForm = (type = "image/png", bytes = png) => {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type }), "photo");
  return form;
};

const urlOf = (key: string) => `https://images.test/${key}`;
const urlKey = (url: string) => url.replace("https://images.test/", "");
const isStored = (url: string) =>
  storedObjects.has(urlKey(url)) || storedObjects.has(`${urlKey(url)}-thumbnail`);

const firstPage = { query: { limit: 20, offset: 0 } };

layer(TestServerLayer, { timeout: "2 minutes" })("Yarn HTTP API", (it) => {
  it.effect("rejects requests without a session", () =>
    Effect.gen(function* () {
      const anonymous = yield* HttpApiClient.make(Api);
      const errors = yield* Effect.all([
        anonymous.brands.list(firstPage).pipe(Effect.flip),
        anonymous.yarns.list(firstPage).pipe(Effect.flip),
      ]);
      assert.deepStrictEqual(
        errors.map((error) => error._tag),
        ["Unauthorized", "Unauthorized"],
      );
    }),
  );

  it.effect("creates, reads, updates and deletes a brand", () =>
    Effect.gen(function* () {
      const client = yield* signUp("brand@example.com");

      const created = yield* client.brands.create({ payload: drops });
      assert.strictEqual(created.name, "Drops");
      assert.deepStrictEqual(yield* client.brands.getById({ params: { id: created.id } }), created);

      const updated = yield* client.brands.update({
        params: { id: created.id },
        payload: { name: "Garnstudio", notes: Option.some("Norwegian") },
      });
      assert.strictEqual(updated.name, "Garnstudio");
      assert.deepStrictEqual(updated.notes, Option.some("Norwegian"));

      const listed = yield* client.brands.list(firstPage);
      assert.deepStrictEqual(listed, { items: [updated], total: 1 });

      // A brand cannot go while yarns reference it.
      const yarn = yield* client.yarns.create({ payload: merino(created.id) });
      const inUse = yield* client.brands.remove({ params: { id: created.id } }).pipe(Effect.flip);
      assert.strictEqual(inUse._tag, "BrandInUse");

      yield* client.yarns.remove({ params: { id: yarn.id } });
      yield* client.brands.remove({ params: { id: created.id } });
      const error = yield* client.brands.getById({ params: { id: created.id } }).pipe(Effect.flip);
      assert.strictEqual(error._tag, "BrandNotFound");
    }),
  );

  it.effect("keeps brand names unique per user, regardless of case", () =>
    Effect.gen(function* () {
      const client = yield* signUp("namer@example.com");
      const brand = yield* client.brands.create({ payload: drops });
      const other = yield* client.brands.create({ payload: { ...drops, name: "Sandnes" } });

      const errors = yield* Effect.all([
        client.brands.create({ payload: { ...drops, name: "DROPS" } }).pipe(Effect.flip),
        client.brands
          .update({ params: { id: other.id }, payload: { ...drops, name: "dRoPs" } })
          .pipe(Effect.flip),
      ]);
      assert.deepStrictEqual(
        errors.map((error) => error._tag),
        ["BrandNameTaken", "BrandNameTaken"],
      );

      // Renaming a brand to its own name, in another case, is no conflict.
      const renamed = yield* client.brands.update({
        params: { id: brand.id },
        payload: { ...drops, name: "DROPS" },
      });
      assert.strictEqual(renamed.name, "DROPS");

      // Another user may use the same name.
      const stranger = yield* signUp("stranger@example.com");
      assert.strictEqual((yield* stranger.brands.create({ payload: drops })).name, "Drops");
    }),
  );

  it.effect("creates, reads, updates and deletes a yarn", () =>
    Effect.gen(function* () {
      const client = yield* signUp("owner@example.com");
      const brand = yield* client.brands.create({ payload: drops });
      const payload = merino(brand.id);

      const created = yield* client.yarns.create({ payload });
      assert.strictEqual(created.brandId, brand.id);
      assert.strictEqual(created.name, "Merino Extra Fine");
      assert.strictEqual(created.hookSizeMm, 2.25);
      assert.deepStrictEqual(created.weightGrams, Option.some(12.5));
      assert.deepStrictEqual(created.composition, payload.composition);
      assert.deepStrictEqual(created.coverPhoto, Option.none());

      const fetched = yield* client.yarns.getById({ params: { id: created.id } });
      assert.deepStrictEqual(fetched, created);

      const other = yield* client.brands.create({ payload: { ...drops, name: "Sandnes" } });
      const updated = yield* client.yarns.update({
        params: { id: created.id },
        payload: {
          ...payload,
          brandId: other.id,
          hookSizeMm: 2.5,
          composition: Option.some([
            { fiber: "wool", percentage: 75 },
            { fiber: "nylon", percentage: 25 },
          ] as const),
        },
      });
      assert.strictEqual(updated.brandId, other.id);
      assert.strictEqual(updated.hookSizeMm, 2.5);
      assert.deepStrictEqual(updated.composition.pipe(Option.map((c) => c.length)), Option.some(2));
      assert.strictEqual(updated.createdAt.epochMilliseconds, created.createdAt.epochMilliseconds);

      const listed = yield* client.yarns.list(firstPage);
      assert.deepStrictEqual(
        listed.items.map(({ yarn }) => yarn.id),
        [created.id],
      );
      assert.strictEqual(listed.total, 1);

      yield* client.yarns.remove({ params: { id: created.id } });
      const error = yield* client.yarns.getById({ params: { id: created.id } }).pipe(Effect.flip);
      assert.strictEqual(error._tag, "YarnNotFound");
    }),
  );

  it.effect("creates, reads, updates and deletes a colorway", () =>
    Effect.gen(function* () {
      const client = yield* signUp("dyer@example.com");
      const yarn = yield* createYarn(client);
      const other = yield* client.yarns.create({ payload: merino(yarn.brandId) });

      const created = yield* client.colorways.create({ payload: { ...offWhite, yarnId: yarn.id } });
      assert.strictEqual(created.yarnId, yarn.id);
      assert.strictEqual(created.colorFamily, "white");
      assert.deepStrictEqual(created.exactColor, Option.some("#f5f0e6"));
      assert.deepStrictEqual(created.coverPhoto, Option.none());
      assert.deepStrictEqual(created.photos, []);
      assert.deepStrictEqual(
        yield* client.colorways.getById({ params: { id: created.id } }),
        created,
      );

      const updated = yield* client.colorways.update({
        params: { id: created.id },
        payload: { ...offWhite, name: "Cream", colorFamily: "white", exactColor: Option.none() },
      });
      assert.strictEqual(updated.name, "Cream");
      assert.deepStrictEqual(updated.exactColor, Option.none());

      // Listed under its own yarn only.
      const listed = yield* client.colorways.list({
        query: { ...firstPage.query, yarnId: yarn.id },
      });
      assert.deepStrictEqual(listed, { items: [{ ...updated, skeinCount: 0 }], total: 1 });
      const empty = yield* client.colorways.list({
        query: { ...firstPage.query, yarnId: other.id },
      });
      assert.deepStrictEqual(empty, { items: [], total: 0 });

      // Summarized on its yarn's row.
      const yarns = yield* client.yarns.list(firstPage);
      const row = yarns.items.find((item) => item.yarn.id === yarn.id);
      assert.strictEqual(row?.brandName, "Drops");
      assert.strictEqual(row?.colorwayCount, 1);
      assert.deepStrictEqual(row?.colorChips, [
        { colorFamily: "white", exactColor: Option.none() },
      ]);

      yield* client.colorways.remove({ params: { id: created.id } });
      const error = yield* client.colorways
        .getById({ params: { id: created.id } })
        .pipe(Effect.flip);
      assert.strictEqual(error._tag, "ColorwayNotFound");
    }),
  );

  it.effect("deletes a yarn's colorways and their photos with it", () =>
    Effect.gen(function* () {
      const client = yield* signUp("declutter@example.com");
      const colorway = yield* createColorway(client);
      const withPhoto = yield* client.colorways.addPhoto({
        params: { id: colorway.id },
        payload: photoForm(),
      });
      const [photo] = withPhoto.photos;
      assert.isTrue(isStored(photo.url));

      yield* client.yarns.remove({ params: { id: colorway.yarnId } });
      const error = yield* client.colorways
        .getById({ params: { id: colorway.id } })
        .pipe(Effect.flip);
      assert.strictEqual(error._tag, "ColorwayNotFound");
      assert.isFalse(isStored(photo.url));
    }),
  );

  it.effect("creates, reads, updates and deletes a skein with its colorway", () =>
    Effect.gen(function* () {
      const client = yield* signUp("stasher@example.com");
      const colorway = yield* createColorway(client);
      const withCover = yield* client.colorways.setCoverPhoto({
        params: { id: colorway.id },
        payload: photoForm(),
      });

      const created = yield* client.skeins.create({
        payload: {
          colorwayId: colorway.id,
          remaining: 100,
          dyeLot: Option.some("4521"),
          notes: Option.none(),
        },
      });
      assert.strictEqual(created.remaining, 100);
      assert.deepStrictEqual(created.dyeLot, Option.some("4521"));
      assert.deepStrictEqual(created.colorway, withCover);
      assert.deepStrictEqual(yield* client.skeins.getById({ params: { id: created.id } }), created);

      const updated = yield* client.skeins.update({
        params: { id: created.id },
        payload: { remaining: 25, dyeLot: Option.none(), notes: Option.some("Half a hat") },
      });
      assert.strictEqual(updated.remaining, 25);
      assert.deepStrictEqual(updated.dyeLot, Option.none());
      assert.deepStrictEqual(updated.notes, Option.some("Half a hat"));
      assert.deepStrictEqual(updated.colorway, withCover);

      // Lists serve the colorway's thumbnails.
      const listed = yield* client.skeins.list(firstPage);
      assert.strictEqual(listed.total, 1);
      assert.deepStrictEqual(
        listed.items[0].colorway.coverPhoto,
        Option.map(withCover.coverPhoto, (url) => `${url}-thumbnail`),
      );

      yield* client.skeins.remove({ params: { id: created.id } });
      const error = yield* client.skeins.getById({ params: { id: created.id } }).pipe(Effect.flip);
      assert.strictEqual(error._tag, "SkeinNotFound");
    }),
  );

  it.effect("deletes a colorway's skeins with it", () =>
    Effect.gen(function* () {
      const client = yield* signUp("moths@example.com");
      const colorway = yield* createColorway(client);
      const skein = yield* client.skeins.create({
        payload: {
          colorwayId: colorway.id,
          remaining: 50,
          dyeLot: Option.none(),
          notes: Option.none(),
        },
      });

      yield* client.colorways.remove({ params: { id: colorway.id } });
      const error = yield* client.skeins.getById({ params: { id: skein.id } }).pipe(Effect.flip);
      assert.strictEqual(error._tag, "SkeinNotFound");
    }),
  );

  it.effect("wishes for a colorway once, with its colorway, until it is deleted", () =>
    Effect.gen(function* () {
      const client = yield* signUp("wisher@example.com");
      const colorway = yield* createColorway(client);
      const withCover = yield* client.colorways.setCoverPhoto({
        params: { id: colorway.id },
        payload: photoForm(),
      });

      const created = yield* client.wishes.create({
        payload: { colorwayId: colorway.id, quantity: 3 },
      });
      assert.strictEqual(created.quantity, 3);
      assert.deepStrictEqual(created.colorway, withCover);
      assert.deepStrictEqual(yield* client.wishes.getById({ params: { id: created.id } }), created);

      const duplicate = yield* client.wishes
        .create({ payload: { colorwayId: colorway.id, quantity: 1 } })
        .pipe(Effect.flip);
      assert.strictEqual(duplicate._tag, "WishAlreadyExists");

      const updated = yield* client.wishes.update({
        params: { id: created.id },
        payload: { quantity: 5 },
      });
      assert.strictEqual(updated.quantity, 5);
      assert.deepStrictEqual(updated.colorway, withCover);

      // Lists serve the colorway's thumbnails.
      const listed = yield* client.wishes.list(firstPage);
      assert.strictEqual(listed.total, 1);
      assert.deepStrictEqual(
        listed.items[0].colorway.coverPhoto,
        Option.map(withCover.coverPhoto, (url) => `${url}-thumbnail`),
      );

      yield* client.wishes.remove({ params: { id: created.id } });
      const removed = yield* client.wishes
        .getById({ params: { id: created.id } })
        .pipe(Effect.flip);
      assert.strictEqual(removed._tag, "WishNotFound");

      // Deleting the colorway deletes the wish for it.
      const wish = yield* client.wishes.create({
        payload: { colorwayId: colorway.id, quantity: 1 },
      });
      yield* client.colorways.remove({ params: { id: colorway.id } });
      const cascaded = yield* client.wishes.getById({ params: { id: wish.id } }).pipe(Effect.flip);
      assert.strictEqual(cascaded._tag, "WishNotFound");
    }),
  );

  it.effect("pages through yarns without repeating or skipping any", () =>
    Effect.gen(function* () {
      const client = yield* signUp("pager@example.com");
      const brand = yield* client.brands.create({ payload: drops });
      for (let i = 0; i < 5; i++) {
        yield* client.yarns.create({ payload: merino(brand.id) });
      }
      const all = yield* client.yarns.list(firstPage);
      const ids = all.items.map(({ yarn }) => yarn.id);
      assert.strictEqual(new Set(ids).size, 5);

      const pages = yield* Effect.forEach([0, 2, 4, 6], (offset) =>
        client.yarns.list({ query: { limit: 2, offset } }),
      );
      assert.deepStrictEqual(
        pages.map((page) => page.items.map(({ yarn }) => yarn.id)),
        [ids.slice(0, 2), ids.slice(2, 4), ids.slice(4), []],
      );
      assert.isTrue(pages.every((page) => page.total === 5));

      const errors = yield* Effect.forEach(
        [
          { limit: 0, offset: 0 },
          { limit: MAX_PAGE_LIMIT + 1, offset: 0 },
          { limit: 1.5, offset: 0 },
          { limit: 1, offset: -1 },
        ],
        (query) => client.yarns.list({ query }).pipe(Effect.flip),
      );
      assert.isTrue(errors.every((error) => error._tag === "SchemaError"));
    }),
  );

  it.effect("lists each colorway with its stash skein count", () =>
    Effect.gen(function* () {
      const client = yield* signUp("stock@example.com");
      const stocked = yield* createColorway(client);
      const empty = yield* client.colorways.create({
        payload: { ...offWhite, yarnId: stocked.yarnId, name: "Navy", colorFamily: "blue" },
      });
      for (const remaining of [100, 50] as const) {
        yield* client.skeins.create({
          payload: {
            colorwayId: stocked.id,
            remaining,
            dyeLot: Option.none(),
            notes: Option.none(),
          },
        });
      }

      const listed = yield* client.colorways.list({
        query: { ...firstPage.query, yarnId: stocked.yarnId },
      });
      assert.deepStrictEqual(
        new Map(listed.items.map((item) => [item.id, item.skeinCount])),
        new Map([
          [stocked.id, 2],
          [empty.id, 0],
        ]),
      );
    }),
  );

  it.effect("filters and searches yarns, counting the filtered set", () =>
    Effect.gen(function* () {
      const client = yield* signUp("finder@example.com");
      const brand = yield* client.brands.create({ payload: drops });
      const phildar = yield* client.brands.create({ payload: { ...drops, name: "Phildar" } });
      const merinoYarn = yield* client.yarns.create({ payload: merino(brand.id) });
      const alpaca = yield* client.yarns.create({
        payload: {
          ...merino(brand.id),
          name: "Alpaca",
          weight: "medium",
          composition: Option.some([{ fiber: "alpaca", percentage: 100 }] as const),
        },
      });
      const coton = yield* client.yarns.create({
        payload: {
          ...merino(phildar.id),
          name: "Phil Coton 3",
          weight: "light",
          composition: Option.some([
            { fiber: "cotton", percentage: 50 },
            { fiber: "acrylic", percentage: 50 },
          ] as const),
          notes: Option.some("Pour l'été"),
        },
      });
      const addColorway = (yarnId: YarnId, name: string, colorFamily: "white" | "blue") =>
        client.colorways.create({ payload: { ...offWhite, yarnId, name, colorFamily } });
      const white = yield* addColorway(merinoYarn.id, "Off White", "white");
      const ocean = yield* addColorway(merinoYarn.id, "Bleu Océan", "blue");
      yield* addColorway(merinoYarn.id, "Navy", "blue");
      yield* addColorway(merinoYarn.id, "Sky", "blue");
      const ecru = yield* client.colorways.create({
        payload: { ...offWhite, yarnId: coton.id, name: "Ecru", notes: Option.some("Très doux") },
      });
      for (const remaining of [100, 50] as const) {
        yield* client.skeins.create({
          payload: { colorwayId: white.id, remaining, dyeLot: Option.none(), notes: Option.none() },
        });
      }

      const list = (query: Omit<YarnListParams, "limit" | "offset">) =>
        client.yarns.list({ query: { ...firstPage.query, ...query } });
      const names = (query: Omit<YarnListParams, "limit" | "offset">) =>
        list(query).pipe(
          Effect.map(({ items, total }) => ({ names: items.map(({ yarn }) => yarn.name), total })),
        );

      // Unfiltered, every colorway is a chip and nothing is matched.
      const all = yield* list({});
      assert.deepStrictEqual(
        all.items.map((item) => [item.yarn.id, item.skeinCount, item.matchedColorwayIds]),
        [
          [alpaca.id, 0, []],
          [merinoYarn.id, 2, []],
          [coton.id, 0, []],
        ],
      );
      assert.strictEqual(all.items[1].colorChips.length, 4);

      // Search ignores case and accents, and looks at names and notes only.
      const searched = yield* list({ q: "OCEAN" });
      assert.deepStrictEqual(
        searched.items.map((item) => [item.yarn.id, item.matchedColorwayIds]),
        [[merinoYarn.id, [ocean.id]]],
      );
      assert.deepStrictEqual(yield* names({ q: "phildar" }), { names: ["Phil Coton 3"], total: 1 });
      assert.deepStrictEqual(yield* names({ q: "ete" }), { names: ["Phil Coton 3"], total: 1 });
      const doux = yield* list({ q: "doux" });
      assert.deepStrictEqual(doux.items[0].matchedColorwayIds, [ecru.id]);
      assert.deepStrictEqual(yield* names({ q: "blue" }), { names: [], total: 0 });
      assert.deepStrictEqual(yield* names({ q: "%" }), { names: [], total: 0 });

      // Values of one filter are OR'd, filters are AND'd.
      assert.deepStrictEqual(yield* names({ brandId: [brand.id] }), {
        names: ["Alpaca", "Merino Extra Fine"],
        total: 2,
      });
      assert.deepStrictEqual(yield* names({ brandId: [brand.id, phildar.id], weight: ["light"] }), {
        names: ["Phil Coton 3"],
        total: 1,
      });
      assert.deepStrictEqual(yield* names({ fiber: ["acrylic"] }), {
        names: ["Phil Coton 3"],
        total: 1,
      });
      assert.deepStrictEqual(yield* names({ fiber: ["merino", "alpaca"] }), {
        names: ["Alpaca", "Merino Extra Fine"],
        total: 2,
      });
      const blues = yield* list({ colorFamily: ["blue"] });
      assert.deepStrictEqual(
        blues.items.map((item) => [item.yarn.id, item.matchedColorwayIds.length]),
        [[merinoYarn.id, 3]],
      );
      assert.deepStrictEqual(yield* names({ stock: "owned" }), {
        names: ["Merino Extra Fine"],
        total: 1,
      });
      assert.deepStrictEqual(yield* names({ stock: "none" }), {
        names: ["Alpaca", "Phil Coton 3"],
        total: 2,
      });
      assert.deepStrictEqual(yield* names({ stock: "all" }), {
        names: ["Alpaca", "Merino Extra Fine", "Phil Coton 3"],
        total: 3,
      });
      assert.deepStrictEqual(yield* names({ colorFamily: ["white"], stock: "none" }), {
        names: ["Phil Coton 3"],
        total: 1,
      });

      // `total` counts the filtered set, not the page.
      const page = yield* client.yarns.list({
        query: { limit: 1, offset: 0, colorFamily: ["white"] },
      });
      assert.deepStrictEqual(
        { count: page.items.length, total: page.total },
        { count: 1, total: 2 },
      );
    }),
  );

  it.effect("rejects a composition that does not add up to 100%", () =>
    Effect.gen(function* () {
      const client = yield* signUp("chemist@example.com");
      const brand = yield* client.brands.create({ payload: drops });
      const error = yield* client.yarns
        .create({
          payload: {
            ...merino(brand.id),
            composition: Option.some([{ fiber: "wool", percentage: 80 }]),
          },
        })
        .pipe(Effect.flip);
      assert.strictEqual(error._tag, "SchemaError");
    }),
  );

  it.effect("rejects text longer than the limit", () =>
    Effect.gen(function* () {
      const client = yield* signUp("novelist@example.com");
      const error = yield* client.brands
        .create({ payload: { ...drops, name: "a".repeat(MAX_TEXT_LENGTH + 1) } })
        .pipe(Effect.flip);
      assert.strictEqual(error._tag, "SchemaError");
    }),
  );

  it.effect("keeps concurrent creates within the per-user yarn limit", () =>
    Effect.gen(function* () {
      const client = yield* signUp("stash@example.com");
      const { id, brandId } = yield* createYarn(client);
      // One yarn short of the limit.
      const sql = yield* SqlClient.SqlClient;
      yield* sql`
        INSERT INTO yarns (id, user_id, brand_id, name, hook_size_mm, weight, created_at, updated_at)
        SELECT gen_random_uuid(), user_id, brand_id, name, hook_size_mm, weight, now(), now()
        FROM yarns, generate_series(1, ${MAX_YARNS_PER_USER - 2})
        WHERE id = ${id}
      `;

      const results = yield* Effect.all(
        Array.from({ length: 3 }, () =>
          client.yarns.create({ payload: merino(brandId) }).pipe(Effect.result),
        ),
        { concurrency: "unbounded" },
      );
      const failures = results.filter(Result.isFailure).map((result) => result.failure);
      assert.deepStrictEqual(
        failures.map((failure) => failure._tag),
        ["YarnLimitReached", "YarnLimitReached"],
      );
      assert.strictEqual((yield* client.yarns.list(firstPage)).total, MAX_YARNS_PER_USER);
    }),
  );

  it.effect("keeps concurrent creates within the per-yarn colorway limit", () =>
    Effect.gen(function* () {
      const client = yield* signUp("palette@example.com");
      const { id, yarnId } = yield* createColorway(client);
      // One colorway short of the limit.
      const sql = yield* SqlClient.SqlClient;
      yield* sql`
        INSERT INTO colorways (id, yarn_id, name, color_family, created_at, updated_at)
        SELECT gen_random_uuid(), yarn_id, name, color_family, now(), now()
        FROM colorways, generate_series(1, ${MAX_COLORWAYS_PER_YARN - 2})
        WHERE id = ${id}
      `;

      const results = yield* Effect.all(
        Array.from({ length: 3 }, () =>
          client.colorways.create({ payload: { ...offWhite, yarnId } }).pipe(Effect.result),
        ),
        { concurrency: "unbounded" },
      );
      const failures = results.filter(Result.isFailure).map((result) => result.failure._tag);
      assert.deepStrictEqual(failures, ["ColorwayLimitReached", "ColorwayLimitReached"]);
    }),
  );

  it.effect("stores a yarn cover and returns its public URL", () =>
    Effect.gen(function* () {
      const client = yield* signUp("cover@example.com");
      const { id } = yield* createYarn(client);
      const params = { id };

      const withCover = yield* client.yarns.setCoverPhoto({ params, payload: photoForm() });
      const cover = Option.getOrThrow(withCover.coverPhoto);
      assert.match(cover, new RegExp(`^https://images.test/users/[^/]+/yarns/${id}/[^/]+$`));
      assert.strictEqual(storedObjects.get(urlKey(cover)), "image/webp");
      assert.strictEqual(storedObjects.get(`${urlKey(cover)}-thumbnail`), "image/webp");

      // Lists serve the thumbnail.
      const [listed] = (yield* client.yarns.list(firstPage)).items;
      assert.deepStrictEqual(listed.yarn.coverPhoto, Option.some(`${cover}-thumbnail`));

      // Replacing the cover deletes the previous object and its thumbnail.
      const replaced = yield* client.yarns.setCoverPhoto({ params, payload: photoForm() });
      assert.isFalse(isStored(cover));

      const uncovered = yield* client.yarns.removeCoverPhoto({ params });
      assert.deepStrictEqual(uncovered.coverPhoto, Option.none());
      assert.isFalse(isStored(Option.getOrThrow(replaced.coverPhoto)));
    }),
  );

  it.effect("stores colorway photos and returns their public URLs", () =>
    Effect.gen(function* () {
      const client = yield* signUp("photographer@example.com");
      const { id, yarnId } = yield* createColorway(client);
      const params = { id };

      const withCover = yield* client.colorways.setCoverPhoto({ params, payload: photoForm() });
      const cover = Option.getOrThrow(withCover.coverPhoto);
      assert.match(
        cover,
        new RegExp(`^https://images.test/users/[^/]+/yarns/${yarnId}/colorways/${id}/[^/]+$`),
      );

      // Lists serve the thumbnail.
      const [listed] = (yield* client.colorways.list({ query: { ...firstPage.query, yarnId } }))
        .items;
      assert.deepStrictEqual(listed.coverPhoto, Option.some(`${cover}-thumbnail`));

      const replaced = yield* client.colorways.setCoverPhoto({ params, payload: photoForm() });
      assert.isFalse(isStored(cover));

      for (let i = 0; i < 3; i++) {
        yield* client.colorways.addPhoto({ params, payload: photoForm("image/jpeg") });
      }
      const limit = yield* client.colorways
        .addPhoto({ params, payload: photoForm() })
        .pipe(Effect.flip);
      assert.strictEqual(limit._tag, "ColorwayPhotoLimitReached");

      const full = yield* client.colorways.getById({ params });
      assert.strictEqual(full.photos.length, 3);
      const removed = yield* client.colorways.removePhoto({
        params: { id, photoId: full.photos[0].id },
      });
      assert.deepStrictEqual(removed.photos, full.photos.slice(1));
      assert.isFalse(isStored(full.photos[0].url));

      // A cover is not a gallery photo, even though both share a key format.
      const coverId = PhotoId.make(urlKey(Option.getOrThrow(replaced.coverPhoto)).split("/")[6]);
      yield* client.colorways.removePhoto({ params: { id, photoId: coverId } });
      assert.isTrue(isStored(Option.getOrThrow(replaced.coverPhoto)));

      const uncovered = yield* client.colorways.removeCoverPhoto({ params });
      assert.deepStrictEqual(uncovered.coverPhoto, Option.none());
      assert.isFalse(isStored(Option.getOrThrow(replaced.coverPhoto)));

      // Deleting the colorway deletes its remaining photos.
      yield* client.colorways.remove({ params });
      assert.isFalse(removed.photos.some((photo) => isStored(photo.url)));
    }),
  );

  it.effect("keeps every concurrent upload within the photo limit", () =>
    Effect.gen(function* () {
      const client = yield* signUp("rush@example.com");
      const { id } = yield* createColorway(client);
      const results = yield* Effect.all(
        Array.from({ length: 5 }, () =>
          client.colorways.addPhoto({ params: { id }, payload: photoForm() }).pipe(Effect.result),
        ),
        { concurrency: "unbounded" },
      );
      const failures = results.filter(Result.isFailure).map((result) => result.failure._tag);
      assert.deepStrictEqual(failures, ["ColorwayPhotoLimitReached", "ColorwayPhotoLimitReached"]);

      // The rejected uploads are deleted, the accepted ones all kept.
      const { photos } = yield* client.colorways.getById({ params: { id } });
      assert.strictEqual(photos.length, 3);
      const stored = [...storedObjects.keys()].filter((key) => key.includes(`/colorways/${id}/`));
      assert.strictEqual(stored.length, 6);
      assert.isTrue(photos.every((photo) => isStored(photo.url)));
    }),
  );

  it.effect("rejects uploads past the per-user quota", () =>
    Effect.gen(function* () {
      const client = yield* signUp("hoarder@example.com");
      const { id, yarnId } = yield* createColorway(client);
      // Fill the quota with colorways holding a cover and three photos each.
      const sql = yield* SqlClient.SqlClient;
      yield* sql`
        INSERT INTO colorways (id, yarn_id, name, color_family, cover_photo, photos,
          created_at, updated_at)
        SELECT gen_random_uuid(), yarn_id, name, color_family, 'cover', '["a", "b", "c"]',
          now(), now()
        FROM colorways, generate_series(1, ${MAX_PHOTOS_PER_USER / 4})
        WHERE id = ${id}
      `;

      const errors = yield* Effect.all([
        client.colorways.addPhoto({ params: { id }, payload: photoForm() }).pipe(Effect.flip),
        client.colorways.setCoverPhoto({ params: { id }, payload: photoForm() }).pipe(Effect.flip),
        client.yarns
          .setCoverPhoto({ params: { id: yarnId }, payload: photoForm() })
          .pipe(Effect.flip),
      ]);
      assert.deepStrictEqual(
        errors.map((error) => error._tag),
        ["StorageQuotaExceeded", "StorageQuotaExceeded", "StorageQuotaExceeded"],
      );
    }),
  );

  it.effect("rejects photos that are not images", () =>
    Effect.gen(function* () {
      const client = yield* signUp("hacker@example.com");
      const { id } = yield* createColorway(client);
      const error = yield* client.colorways
        .setCoverPhoto({ params: { id }, payload: photoForm("text/html") })
        .pipe(Effect.flip);
      assert.strictEqual(error._tag, "HttpClientError");

      const corrupt = yield* client.colorways
        .addPhoto({ params: { id }, payload: photoForm("image/png", new Uint8Array([1, 2, 3])) })
        .pipe(Effect.flip);
      assert.strictEqual(corrupt._tag, "InvalidImage");
    }),
  );

  it.effect("hides brands, yarns and colorways from users who do not own them", () =>
    Effect.gen(function* () {
      const alice = yield* signUp("alice@example.com");
      const bob = yield* signUp("bob@example.com");
      const colorway = yield* createColorway(alice);
      const yarn = yield* alice.yarns.getById({ params: { id: colorway.yarnId } });
      const brand = yield* alice.brands.getById({ params: { id: yarn.brandId } });

      assert.deepStrictEqual(yield* bob.brands.list(firstPage), { items: [], total: 0 });
      assert.deepStrictEqual(yield* bob.yarns.list(firstPage), { items: [], total: 0 });
      assert.deepStrictEqual(
        yield* bob.colorways.list({ query: { ...firstPage.query, yarnId: yarn.id } }),
        { items: [], total: 0 },
      );

      const brandParams = { id: brand.id };
      const yarnParams = { id: yarn.id };
      const colorwayParams = { id: colorway.id };
      const errors = yield* Effect.all([
        bob.brands.getById({ params: brandParams }).pipe(Effect.flip),
        bob.brands.update({ params: brandParams, payload: drops }).pipe(Effect.flip),
        bob.brands.remove({ params: brandParams }).pipe(Effect.flip),
        bob.yarns.getById({ params: yarnParams }).pipe(Effect.flip),
        bob.yarns.update({ params: yarnParams, payload: merino(brand.id) }).pipe(Effect.flip),
        bob.yarns.remove({ params: yarnParams }).pipe(Effect.flip),
        bob.yarns.setCoverPhoto({ params: yarnParams, payload: photoForm() }).pipe(Effect.flip),
        bob.colorways.getById({ params: colorwayParams }).pipe(Effect.flip),
        bob.colorways.update({ params: colorwayParams, payload: offWhite }).pipe(Effect.flip),
        bob.colorways.remove({ params: colorwayParams }).pipe(Effect.flip),
        bob.colorways.addPhoto({ params: colorwayParams, payload: photoForm() }).pipe(Effect.flip),
        // Nor can bob attach anything to them.
        bob.yarns.create({ payload: merino(brand.id) }).pipe(Effect.flip),
        bob.colorways.create({ payload: { ...offWhite, yarnId: yarn.id } }).pipe(Effect.flip),
      ]);
      assert.deepStrictEqual(
        errors.map((error) => error._tag),
        [
          "BrandNotFound",
          "BrandNotFound",
          "BrandNotFound",
          "YarnNotFound",
          "YarnNotFound",
          "YarnNotFound",
          "YarnNotFound",
          "ColorwayNotFound",
          "ColorwayNotFound",
          "ColorwayNotFound",
          "ColorwayNotFound",
          "BrandNotFound",
          "YarnNotFound",
        ],
      );

      // Nor move his own yarn to alice's brand.
      const own = yield* createYarn(bob);
      const moved = yield* bob.yarns
        .update({ params: { id: own.id }, payload: merino(brand.id) })
        .pipe(Effect.flip);
      assert.strictEqual(moved._tag, "BrandNotFound");

      // Nor stash alice's colorway, or reach alice's stash.
      const stash = {
        colorwayId: colorway.id,
        remaining: 100,
        dyeLot: Option.none(),
        notes: Option.none(),
      } as const;
      const skein = yield* alice.skeins.create({ payload: stash });
      const skeinParams = { id: skein.id };
      const skeinErrors = yield* Effect.all([
        bob.skeins.create({ payload: stash }).pipe(Effect.flip),
        bob.skeins.getById({ params: skeinParams }).pipe(Effect.flip),
        bob.skeins.update({ params: skeinParams, payload: stash }).pipe(Effect.flip),
        bob.skeins.remove({ params: skeinParams }).pipe(Effect.flip),
      ]);
      assert.deepStrictEqual(
        skeinErrors.map((error) => error._tag),
        ["ColorwayNotFound", "SkeinNotFound", "SkeinNotFound", "SkeinNotFound"],
      );
      assert.deepStrictEqual(yield* bob.skeins.list(firstPage), { items: [], total: 0 });

      // Nor wish for alice's colorway, or reach alice's wishlist.
      const wish = { colorwayId: colorway.id, quantity: 2 } as const;
      const wished = yield* alice.wishes.create({ payload: wish });
      const wishParams = { id: wished.id };
      const wishErrors = yield* Effect.all([
        bob.wishes.create({ payload: wish }).pipe(Effect.flip),
        bob.wishes.getById({ params: wishParams }).pipe(Effect.flip),
        bob.wishes.update({ params: wishParams, payload: wish }).pipe(Effect.flip),
        bob.wishes.remove({ params: wishParams }).pipe(Effect.flip),
      ]);
      assert.deepStrictEqual(
        wishErrors.map((error) => error._tag),
        ["ColorwayNotFound", "WishNotFound", "WishNotFound", "WishNotFound"],
      );
      assert.deepStrictEqual(yield* bob.wishes.list(firstPage), { items: [], total: 0 });

      // Still intact for their owner.
      assert.deepStrictEqual(yield* alice.skeins.getById({ params: skeinParams }), skein);
      assert.deepStrictEqual(yield* alice.wishes.getById({ params: wishParams }), wished);
      assert.deepStrictEqual(yield* alice.yarns.getById({ params: yarnParams }), yarn);
      assert.deepStrictEqual(yield* alice.colorways.getById({ params: colorwayParams }), colorway);
    }),
  );

  it.effect("imports catalog yarns and colorways for the user to edit", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const [catalogId, yarnId, ...colorwayIds] = Array.from({ length: 5 }, () =>
        crypto.randomUUID(),
      );
      yield* sql`
        INSERT INTO catalogs (id, name, notes) VALUES (${catalogId}, 'Drops', 'Norwegian')
      `;
      yield* sql`
        INSERT INTO catalog_yarns
          (id, catalog_id, name, hook_size_mm, weight, weight_grams, composition, notes)
        VALUES (${yarnId}, ${catalogId}, 'Safran', 3, 'superFine', 50,
          '[{"fiber":"cotton","percentage":100}]', 'Mercerized')
      `;
      yield* sql`
        INSERT INTO catalog_colorways (id, yarn_id, name, color_family, exact_color, notes)
        SELECT unnest(${colorwayIds}::uuid[]), ${yarnId}, unnest(${["Blanc", "Citron", "Corail"]}::text[]),
          'white', NULL, 'Bright'
      `;
      const [blanc, citron, corail] = colorwayIds.map((id) => CatalogColorwayId.make(id));
      const id = CatalogYarnId.make(yarnId);

      const client = yield* signUp("importer@example.com");
      // Reuses the brand of the same name, in any case, and links it.
      const own = yield* client.brands.create({ payload: { ...drops, name: "DROPS" } });

      const [listed] = (yield* client.catalog.listCatalogs(firstPage)).items;
      assert.deepStrictEqual(
        {
          name: listed.catalog.name,
          notes: listed.catalog.notes,
          yarnCount: listed.yarnCount,
          colorwayCount: listed.colorwayCount,
          colorChips: listed.colorChips.length,
        },
        {
          name: "Drops",
          notes: Option.some("Norwegian"),
          yarnCount: 1,
          colorwayCount: 3,
          colorChips: 3,
        },
      );
      const query = { ...firstPage.query, catalogId: listed.catalog.id };
      assert.deepStrictEqual(
        (yield* client.catalog.listYarns({ query })).items[0].importedYarnId,
        Option.none(),
      );

      const imported = yield* client.catalog.importYarn({
        params: { id },
        payload: { colorwayIds: [blanc, citron] },
      });
      assert.strictEqual(imported.brandId, own.id);
      assert.strictEqual(imported.name, "Safran");
      assert.deepStrictEqual(imported.weightGrams, Option.some(50));
      assert.deepStrictEqual(
        imported.composition,
        Option.some([{ fiber: "cotton", percentage: 100 }]),
      );
      assert.deepStrictEqual(imported.notes, Option.some("Mercerized"));

      // The user's yarn and colorways are theirs to change; importing again
      // adds the missing colorways to them and overwrites nothing.
      yield* client.yarns.update({
        params: { id: imported.id },
        payload: { ...merino(own.id), notes: Option.some("Mine") },
      });
      const again = yield* client.catalog.importYarn({
        params: { id },
        payload: { colorwayIds: [citron, corail] },
      });
      assert.strictEqual(again.id, imported.id);
      assert.strictEqual(again.name, "Merino Extra Fine");
      assert.deepStrictEqual(again.notes, Option.some("Mine"));
      const colorways = yield* client.colorways.list({
        query: { ...firstPage.query, yarnId: imported.id },
      });
      assert.deepStrictEqual(
        colorways.items
          .map((c) => [c.name, c.notes] as const)
          .toSorted(([a], [b]) => a.localeCompare(b)),
        [
          ["Blanc", Option.some("Bright")],
          ["Citron", Option.some("Bright")],
          ["Corail", Option.some("Bright")],
        ],
      );
      assert.deepStrictEqual(
        (yield* client.catalog.listYarns({ query })).items[0].importedYarnId,
        Option.some(imported.id),
      );
      assert.deepStrictEqual(
        (yield* client.catalog.listColorways({ params: { id } })).map((c) => [
          c.colorway.name,
          c.imported,
        ]),
        [
          ["Blanc", true],
          ["Citron", true],
          ["Corail", true],
        ],
      );
      const [catalogYarn] = yield* sql`SELECT name FROM catalog_yarns WHERE id = ${yarnId}`;
      assert.strictEqual(catalogYarn.name, "Safran");

      // Another user sees nothing imported, and gets a brand for the catalog
      // with its name and notes.
      const stranger = yield* signUp("browser@example.com");
      const theirs = yield* stranger.catalog.listColorways({ params: { id } });
      assert.isTrue(theirs.every((c) => !c.imported));
      const theirYarn = yield* stranger.catalog.importYarn({
        params: { id },
        payload: { colorwayIds: [blanc] },
      });
      const theirBrand = yield* stranger.brands.getById({ params: { id: theirYarn.brandId } });
      assert.deepStrictEqual(
        [theirBrand.name, theirBrand.notes],
        ["Drops", Option.some("Norwegian")],
      );

      const missing = yield* client.catalog
        .importYarn({
          params: { id: CatalogYarnId.make(crypto.randomUUID()) },
          payload: { colorwayIds: [blanc] },
        })
        .pipe(Effect.flip);
      assert.strictEqual(missing._tag, "CatalogYarnNotFound");
    }),
  );

  it.effect("imports into the brand linked to the catalog, whatever its name", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const [catalogId, ...yarnIds] = Array.from({ length: 3 }, () => crypto.randomUUID());
      yield* sql`INSERT INTO catalogs (id, name) VALUES (${catalogId}, 'Sandnes Garn')`;
      yield* sql`
        INSERT INTO catalog_yarns (id, catalog_id, name, hook_size_mm, weight)
        SELECT unnest(${yarnIds}::uuid[]), ${catalogId}, unnest(${["Peer Gynt", "Tynn"]}::text[]), 3,
          'superFine'
      `;
      const [first, second] = yarnIds.map((id) => CatalogYarnId.make(id));
      const colorway = CatalogColorwayId.make(crypto.randomUUID());

      const client = yield* signUp("loyal@example.com");
      const yarn = yield* client.catalog.importYarn({
        params: { id: first },
        payload: { colorwayIds: [colorway] },
      });
      yield* client.brands.update({
        params: { id: yarn.brandId },
        payload: { name: "My Sandnes", notes: Option.none() },
      });
      // A brand of the catalog's name now exists too, but is not linked.
      yield* client.brands.create({ payload: { name: "Sandnes Garn", notes: Option.none() } });

      const next = yield* client.catalog.importYarn({
        params: { id: second },
        payload: { colorwayIds: [colorway] },
      });
      assert.strictEqual(next.brandId, yarn.brandId);
    }),
  );

  it.effect("shows catalog photos through the link until the user adds their own", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const [catalogId, yarnId, colorwayId] = Array.from({ length: 3 }, () => crypto.randomUUID());
      // Keys end with the photo's id, like the users' photos.
      const [yarnCover, cover, a, b] = Array.from(
        { length: 4 },
        () => `catalogs/${catalogId}/${crypto.randomUUID()}`,
      );
      yield* sql`INSERT INTO catalogs (id, name) VALUES (${catalogId}, 'Phildar')`;
      yield* sql`
        INSERT INTO catalog_yarns (id, catalog_id, name, hook_size_mm, weight, cover_photo)
        VALUES (${yarnId}, ${catalogId}, 'Phil Coton 3', 3.5, 'fine', ${yarnCover})
      `;
      yield* sql`
        INSERT INTO catalog_colorways (id, yarn_id, name, color_family, cover_photo, photos)
        VALUES (${colorwayId}, ${yarnId}, 'Ecru', 'white', ${cover},
          ${JSON.stringify([a, b])})
      `;

      const client = yield* signUp("browser-of-photos@example.com");
      const yarn = yield* client.catalog.importYarn({
        params: { id: CatalogYarnId.make(yarnId) },
        payload: { colorwayIds: [CatalogColorwayId.make(colorwayId)] },
      });
      assert.deepStrictEqual(yarn.coverPhoto, Option.some(urlOf(yarnCover)));
      assert.isTrue(yarn.coverPhotoFromCatalog);
      const [listedYarn] = (yield* client.yarns.list(firstPage)).items;
      assert.deepStrictEqual(
        listedYarn.yarn.coverPhoto,
        Option.some(urlOf(`${yarnCover}-thumbnail`)),
      );

      const [colorway] = (yield* client.colorways.list({
        query: { ...firstPage.query, yarnId: yarn.id },
      })).items;
      const params = { id: colorway.id };
      const shown = yield* client.colorways.getById({ params });
      assert.deepStrictEqual(shown.coverPhoto, Option.some(urlOf(cover)));
      assert.deepStrictEqual(
        shown.photos.map((photo) => photo.url),
        [urlOf(a), urlOf(b)],
      );
      assert.isTrue(shown.coverPhotoFromCatalog);
      assert.isTrue(shown.photosFromCatalog);

      // Skeins and wishes show them too.
      const skein = yield* client.skeins.create({
        payload: {
          colorwayId: colorway.id,
          remaining: 100,
          dyeLot: Option.none(),
          notes: Option.none(),
        },
      });
      assert.deepStrictEqual(skein.colorway, shown);

      // Removing catalog photos does nothing.
      const kept = yield* client.colorways.removePhoto({
        params: { id: colorway.id, photoId: shown.photos[0].id },
      });
      assert.deepStrictEqual(kept, shown);
      const stillShown = yield* client.colorways.removeCoverPhoto({ params });
      assert.deepStrictEqual(stillShown.coverPhoto, shown.coverPhoto);
      const stillCovered = yield* client.yarns.removeCoverPhoto({ params: { id: yarn.id } });
      assert.deepStrictEqual(stillCovered.coverPhoto, yarn.coverPhoto);

      // An own photo replaces them, and removing it shows them again.
      const withCover = yield* client.colorways.setCoverPhoto({ params, payload: photoForm() });
      assert.isFalse(withCover.coverPhotoFromCatalog);
      assert.isTrue(isStored(Option.getOrThrow(withCover.coverPhoto)));
      const withPhoto = yield* client.colorways.addPhoto({ params, payload: photoForm() });
      assert.strictEqual(withPhoto.photos.length, 1);
      assert.isFalse(withPhoto.photosFromCatalog);
      const uncovered = yield* client.colorways.removeCoverPhoto({ params });
      assert.deepStrictEqual(uncovered.coverPhoto, Option.some(urlOf(cover)));
      const emptied = yield* client.colorways.removePhoto({
        params: { id: colorway.id, photoId: withPhoto.photos[0].id },
      });
      assert.deepStrictEqual(emptied.photos, shown.photos);

      // Catalog photos cost no quota.
      const [{ count }] = yield* sql<{ readonly count: number }>`
        SELECT count(cover_photo)::int + sum(jsonb_array_length(photos))::int AS count
        FROM colorways WHERE id = ${colorway.id}
      `;
      assert.strictEqual(count, 0);
    }),
  );

  it.effect("saves a new yarn with a new brand and its colorways at once", () =>
    Effect.gen(function* () {
      const client = yield* signUp("all-at-once@example.com");
      const { yarn, colorways } = yield* client.yarns.createFull({
        payload: fullMerino("Drops", [
          offWhite,
          { ...offWhite, name: "Navy", colorFamily: "blue" },
        ]),
      });
      assert.strictEqual(yarn.name, "Merino Extra Fine");
      assert.deepStrictEqual(
        colorways.map((colorway) => [colorway.name, colorway.yarnId]),
        [
          ["Off White", yarn.id],
          ["Navy", yarn.id],
        ],
      );
      const brand = yield* client.brands.getById({ params: { id: yarn.brandId } });
      assert.strictEqual(brand.name, "Drops");
      assert.deepStrictEqual(yield* client.yarns.getById({ params: { id: yarn.id } }), yarn);
    }),
  );

  it.effect("saves a yarn under the owner's brand of that name, in any case", () =>
    Effect.gen(function* () {
      const client = yield* signUp("same-brand@example.com");
      const brand = yield* client.brands.create({ payload: drops });
      const { yarn } = yield* client.yarns.createFull({
        payload: fullMerino("DROPS", [offWhite]),
      });
      assert.strictEqual(yarn.brandId, brand.id);
      assert.strictEqual((yield* client.brands.list(firstPage)).total, 1);
    }),
  );

  it.effect("updates, creates and deletes colorways as the save lists them", () =>
    Effect.gen(function* () {
      const client = yield* signUp("re-save@example.com");
      const saved = yield* client.yarns.createFull({
        payload: fullMerino("Drops", [
          offWhite,
          { ...offWhite, name: "Navy", colorFamily: "blue" },
        ]),
      });
      const [kept, dropped] = saved.colorways;
      const skein = yield* client.skeins.create({
        payload: {
          colorwayId: dropped.id,
          remaining: 50,
          dyeLot: Option.none(),
          notes: Option.none(),
        },
      });
      const withPhoto = yield* client.colorways.addPhoto({
        params: { id: dropped.id },
        payload: photoForm(),
      });

      const { yarn, colorways } = yield* client.yarns.updateFull({
        params: { id: saved.yarn.id },
        payload: {
          ...fullMerino("Phildar", [
            { ...offWhite, name: "Sage", colorFamily: "green" },
            { ...offWhite, id: kept.id, name: "Ecru" },
          ]),
          name: "Merino Fine",
        },
      });
      assert.strictEqual(yarn.name, "Merino Fine");
      const brand = yield* client.brands.getById({ params: { id: yarn.brandId } });
      assert.strictEqual(brand.name, "Phildar");
      assert.deepStrictEqual(
        colorways.map((colorway) => colorway.name),
        ["Sage", "Ecru"],
      );
      assert.strictEqual(colorways[1].id, kept.id);

      const listed = yield* client.colorways.list({
        query: { ...firstPage.query, yarnId: yarn.id },
      });
      assert.strictEqual(listed.total, 2);
      const errors = yield* Effect.all([
        client.colorways.getById({ params: { id: dropped.id } }).pipe(Effect.flip),
        client.skeins.getById({ params: { id: skein.id } }).pipe(Effect.flip),
      ]);
      assert.deepStrictEqual(
        errors.map((error) => error._tag),
        ["ColorwayNotFound", "SkeinNotFound"],
      );
      assert.isFalse(isStored(withPhoto.photos[0].url));
    }),
  );

  it.effect("saves nothing when a colorway belongs to another yarn", () =>
    Effect.gen(function* () {
      const client = yield* signUp("foreign-colorway@example.com");
      const foreign = yield* createColorway(client);
      const saved = yield* client.yarns.createFull({ payload: fullMerino("Drops", [offWhite]) });

      const errors = yield* Effect.all([
        client.yarns
          .updateFull({
            params: { id: saved.yarn.id },
            payload: {
              ...fullMerino("Phildar", [{ ...offWhite, id: foreign.id }]),
              name: "Renamed",
            },
          })
          .pipe(Effect.flip),
        client.yarns
          .createFull({ payload: fullMerino("Katia", [{ ...offWhite, id: foreign.id }]) })
          .pipe(Effect.flip),
      ]);
      assert.deepStrictEqual(
        errors.map((error) => error._tag),
        ["ColorwayNotFound", "ColorwayNotFound"],
      );

      assert.deepStrictEqual(
        yield* client.yarns.getById({ params: { id: saved.yarn.id } }),
        saved.yarn,
      );
      assert.deepStrictEqual(
        yield* client.colorways.getById({ params: { id: saved.colorways[0].id } }),
        saved.colorways[0],
      );
      assert.strictEqual((yield* client.yarns.list(firstPage)).total, 2);
      const brands = yield* client.brands.list(firstPage);
      assert.deepStrictEqual(
        brands.items.map((brand) => brand.name),
        ["Drops"],
      );
    }),
  );

  it.effect("rejects saving an unknown yarn or one without colorways", () =>
    Effect.gen(function* () {
      const email = "save-errors@example.com";
      const cookie = yield* signUpCookie(email);
      const client = yield* HttpApiClient.make(Api, {
        transformClient: HttpClient.mapRequest(HttpClientRequest.setHeader("cookie", cookie)),
      });
      const error = yield* client.yarns
        .updateFull({
          params: { id: YarnId.make("019a1200-0000-7000-8000-000000000000") },
          payload: fullMerino("Drops", [offWhite]),
        })
        .pipe(Effect.flip);
      assert.strictEqual(error._tag, "YarnNotFound");

      const http = yield* HttpClient.HttpClient;
      const response = yield* http.execute(
        HttpClientRequest.post("/api/yarns/full").pipe(
          HttpClientRequest.setHeader("cookie", cookie),
          HttpClientRequest.bodyJsonUnsafe({
            brandName: "Drops",
            name: "Merino Extra Fine",
            hookSizeMm: 2.25,
            weight: "superFine",
            colorways: [],
          }),
        ),
      );
      assert.strictEqual(response.status, 400);
      assert.strictEqual((yield* client.yarns.list(firstPage)).total, 0);
    }),
  );

  it.effect("returns NotFound errors for unknown ids", () =>
    Effect.gen(function* () {
      const client = yield* signUp("nobody@example.com");
      const id = "019a1200-0000-7000-8000-000000000000";
      const errors = yield* Effect.all([
        client.brands.getById({ params: { id: BrandId.make(id) } }).pipe(Effect.flip),
        client.yarns.getById({ params: { id: YarnId.make(id) } }).pipe(Effect.flip),
        client.colorways.getById({ params: { id: ColorwayId.make(id) } }).pipe(Effect.flip),
        client.yarns.create({ payload: merino(BrandId.make(id)) }).pipe(Effect.flip),
      ]);
      assert.deepStrictEqual(
        errors.map((error) => error._tag),
        ["BrandNotFound", "YarnNotFound", "ColorwayNotFound", "BrandNotFound"],
      );
    }),
  );
});
