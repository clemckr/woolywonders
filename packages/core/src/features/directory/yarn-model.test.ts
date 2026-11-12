import { Option, Result, Schema } from "effect";
import { assert, describe, it } from "vitest";

import { MAX_NOTES_LENGTH, MAX_TEXT_LENGTH } from "#/shared/text.ts";

import { Yarn } from "./yarn-model.ts";

const decode = Schema.decodeUnknownResult(Yarn.jsonCreate);

const yarn = {
  brandId: "019a1200-0000-7000-8000-000000000000",
  name: "Kid-Silk",
  hookSizeMm: 3.5,
  weight: "fine",
};

const composition = (...fibers: Array<[string, number]>) =>
  decode({ ...yarn, composition: fibers.map(([fiber, percentage]) => ({ fiber, percentage })) });

describe("Yarn", () => {
  it("accepts metric, US, UK and Japanese hook sizes within bounds", () => {
    for (const hookSizeMm of [0.6, 1.65, 2.1, 2.25, 2.75, 3.75, 25]) {
      assert.isTrue(Result.isSuccess(decode({ ...yarn, hookSizeMm })));
    }
    for (const hookSizeMm of [0, 0.4, 2.33, 41]) {
      assert.isTrue(Result.isFailure(decode({ ...yarn, hookSizeMm })));
    }
  });

  it("trims names and bounds text lengths in code points", () => {
    const decoded = Result.getOrThrow(decode({ ...yarn, name: "  Kid-Silk " }));
    assert.strictEqual(decoded.name, "Kid-Silk");
    assert.isTrue(Result.isFailure(decode({ ...yarn, name: "   " })));

    const name = "🧶".repeat(MAX_TEXT_LENGTH);
    assert.isTrue(Result.isSuccess(decode({ ...yarn, name })));
    assert.isTrue(Result.isFailure(decode({ ...yarn, name: `${name}a` })));

    const notes = "a".repeat(MAX_NOTES_LENGTH);
    assert.isTrue(Result.isSuccess(decode({ ...yarn, notes })));
    assert.isTrue(Result.isFailure(decode({ ...yarn, notes: `${notes}a` })));
  });

  it("requires a brand", () => {
    assert.isTrue(Result.isFailure(decode({ ...yarn, brandId: undefined })));
    assert.isTrue(Result.isFailure(decode({ ...yarn, brandId: "Drops" })));
  });

  it("accepts decimal weights and lengths", () => {
    const decoded = Result.getOrThrow(decode({ ...yarn, weightGrams: 12.5, lengthMeters: 201.17 }));
    assert.deepStrictEqual(decoded.weightGrams, Option.some(12.5));
    assert.deepStrictEqual(decoded.lengthMeters, Option.some(201.17));
    assert.isTrue(Result.isFailure(decode({ ...yarn, weightGrams: 0 })));
  });

  it("requires each fiber once, adding up to 100%", () => {
    assert.isTrue(Result.isSuccess(composition(["mohair", 70], ["silk", 30])));
    assert.isTrue(Result.isSuccess(composition(["other", 100])));
    assert.isTrue(Result.isFailure(composition(["wool", 50], ["wool", 50])));
    assert.isTrue(Result.isFailure(composition(["wool", 80])));
  });
});
