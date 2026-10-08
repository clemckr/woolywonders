import { Effect } from "effect";

export const add = (a: number, b: number): Effect.Effect<number> => Effect.succeed(a + b);
