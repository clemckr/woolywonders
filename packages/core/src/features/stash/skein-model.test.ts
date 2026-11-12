import { Result, Schema } from "effect";
import { assert, describe, it } from "vitest";

import { Skein } from "./skein-model.ts";

const decode = Schema.decodeUnknownResult(Skein.jsonCreate);

const skein = { colorwayId: "019a1200-0000-7000-8000-000000000000", remaining: 100 };

describe("Skein", () => {
  it("only accepts the listed remaining percentages", () => {
    assert.isTrue(Result.isSuccess(decode(skein)));
    assert.isTrue(Result.isFailure(decode({ ...skein, remaining: 0 })));
    assert.isTrue(Result.isFailure(decode({ ...skein, remaining: 60 })));
  });
});
