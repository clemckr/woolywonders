import { Effect, Schema } from "effect";

export const MAX_PAGE_LIMIT = 100;

// Query string values, so numbers arrive as strings. Missing keys fall back
// to the first page of 20.
export const PageParams = Schema.Struct({
  limit: Schema.FiniteFromString.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 1, maximum: MAX_PAGE_LIMIT }),
  ).pipe(Schema.withDecodingDefaultKey(Effect.succeed("20"))),
  offset: Schema.FiniteFromString.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed("0")),
  ),
});
export type PageParams = typeof PageParams.Type;

// `total` counts every item, not just those in the page.
export const Page = <S extends Schema.Top>(item: S) =>
  Schema.Struct({ items: Schema.Array(item), total: Schema.Int });

export interface Page<A> {
  readonly items: ReadonlyArray<A>;
  readonly total: number;
}
