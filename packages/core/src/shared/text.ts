import { Schema } from "effect";

export const MAX_TEXT_LENGTH = 100;
export const MAX_NOTES_LENGTH = 2000;

// Lengths count code points, like Postgres' `char_length`.
export const ShortText = Schema.Trim.check(
  Schema.isNonEmpty(),
  Schema.isMaxCodePoints(MAX_TEXT_LENGTH),
);

export const Notes = Schema.String.check(Schema.isMaxCodePoints(MAX_NOTES_LENGTH));
