import { add } from "@woolywonders/core";
import { Console, Effect } from "effect";

export const addAndLog = Effect.fn("addAndLog")(function* (a: number, b: number) {
  const sum = yield* add(a, b);
  yield* Console.log(`${a} + ${b} = ${sum}`);
  return sum;
});
