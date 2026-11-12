import { Result, Schema } from "effect";
import { assert, describe, it } from "vitest";

import { Brand } from "./brand-model.ts";

const decode = Schema.decodeUnknownResult(Brand.jsonCreate);

describe("Brand", () => {
  it("keeps the name in the case typed", () => {
    assert.strictEqual(Result.getOrThrow(decode({ name: " DROPS Design " })).name, "DROPS Design");
  });
});
