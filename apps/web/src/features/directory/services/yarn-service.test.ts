import type { Colorway } from "@woolywonders/core";

import { ColorwayId, YarnId } from "@woolywonders/core";
import { DateTime, Effect, Layer, Option } from "effect";
import { FetchHttpClient } from "effect/http";

import { YarnService } from "./yarn-service.ts";

const yarnId = YarnId.make("019a1200-0000-7000-8000-000000000000");

// Runs `saveColorway` against a fetch that records the JSON body it was sent.
const sentPayload = async (input: { colorway?: typeof Colorway.json.Type; exactColor: string }) => {
  let body: unknown;
  const fetch = async (_: RequestInfo | URL, init?: RequestInit) => {
    body = await new Response(init?.body).json();
    return new Response(null, { status: 500 });
  };
  await YarnService.use((yarn) =>
    yarn.saveColorway({
      yarnId: yarnId,
      colorway: input.colorway,
      name: "Sky",
      exactColor: input.exactColor,
    }),
  ).pipe(
    Effect.flip,
    // oxlint-disable-next-line effecttsgo/strict-effect-provide
    Effect.provide(
      YarnService.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fetch))),
    ),
    Effect.runPromise,
  );
  return body;
};

test("derives the color family from a new exact color and keeps it for an unchanged one", async () => {
  expect(await sentPayload({ exactColor: "#FF0000" })).toMatchObject({
    exactColor: "#ff0000",
    colorFamily: "red",
  });

  const colorway: typeof Colorway.json.Type = {
    id: ColorwayId.make("019a1200-0000-7000-8000-000000000001"),
    yarnId,
    name: "Sky",
    colorFamily: "multicolor",
    exactColor: Option.some("#ff0000"),
    coverPhoto: Option.none(),
    photos: [],
    notes: Option.none(),
    coverPhotoFromCatalog: false,
    photosFromCatalog: false,
    createdAt: DateTime.nowUnsafe(),
    updatedAt: DateTime.nowUnsafe(),
  };
  expect(await sentPayload({ colorway, exactColor: "#ff0000" })).toMatchObject({
    colorFamily: "multicolor",
  });
  expect(await sentPayload({ colorway, exactColor: "#0000ff" })).toMatchObject({
    colorFamily: "blue",
  });
});

test("sends repeated query keys for multi-value yarn filters", async () => {
  let url = "";
  const fetch = async (input: RequestInfo | URL) => {
    url = input instanceof Request ? input.url : String(input);
    return new Response(null, { status: 500 });
  };
  await YarnService.use((yarn) =>
    yarn.listYarns({ limit: 20, offset: 40, q: "océan", weight: ["fine", "light"] }),
  ).pipe(
    Effect.flip,
    // oxlint-disable-next-line effecttsgo/strict-effect-provide
    Effect.provide(
      YarnService.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fetch))),
    ),
    Effect.runPromise,
  );
  const query = new URL(url).searchParams;
  expect(query.getAll("weight")).toEqual(["fine", "light"]);
  expect(query.get("q")).toBe("océan");
  expect(query.get("offset")).toBe("40");
});
