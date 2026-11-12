import { Option, Result, Schema } from "effect";
import { assert, describe, it } from "vitest";

import { Colorway } from "./colorway-model.ts";

const decode = Schema.decodeUnknownResult(Colorway.jsonCreate);

const colorway = {
  yarnId: "019a1200-0000-7000-8000-000000000000",
  name: "Off White",
  colorFamily: "white",
};

describe("Colorway", () => {
  it("lowercases the exact color", () => {
    const decoded = Result.getOrThrow(decode({ ...colorway, exactColor: "#F5F0E6" }));
    assert.deepStrictEqual(decoded.exactColor, Option.some("#f5f0e6"));
    assert.isTrue(Result.isFailure(decode({ ...colorway, exactColor: "#F5F0E" })));
  });

  it("only accepts known color families", () => {
    assert.isTrue(Result.isFailure(decode({ ...colorway, colorFamily: "taupe" })));
  });
});
