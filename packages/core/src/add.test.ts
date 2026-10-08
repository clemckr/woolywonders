import { Effect } from "effect";

import { add } from "./add.ts";

describe("add", () => {
  it("adds two numbers", () => {
    expect(Effect.runSync(add(2, 3))).toBe(5);
  });

  it("handles negatives and zero", () => {
    expect(Effect.runSync(add(-2, 2))).toBe(0);
    expect(Effect.runSync(add(0, 0))).toBe(0);
  });

  it("composes with other effects", () => {
    const program = Effect.gen(function* () {
      const x = yield* add(1, 2);
      return yield* add(x, 4);
    });
    expect(Effect.runSync(program)).toBe(7);
  });
});
