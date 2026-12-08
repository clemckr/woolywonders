import { Effect, Schema, Struct } from "effect";
import { Model } from "effect/schema";

import { UserId } from "#/core/auth/index.ts";
import { ColorFamily } from "#/features/directory/colorway-model.ts";
import { YarnWeight } from "#/features/directory/yarn-model.ts";
import { FileContentType } from "#/shared/file.ts";
import { MAX_NOTES_LENGTH, MAX_TEXT_LENGTH, Notes, ShortText } from "#/shared/text.ts";

import { MAX_COUNT, normalize } from "./step-lexicon.ts";

export const PatternId = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("PatternId"));
export type PatternId = typeof PatternId.Type;

// Sections, Steps and Pattern Yarns take their id from the editor, so that
// they keep it from one save to the next.
export const SectionId = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("SectionId"));
export type SectionId = typeof SectionId.Type;

export const StepId = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("StepId"));
export type StepId = typeof StepId.Type;

export const PatternYarnId = Schema.String.check(Schema.isUUID()).pipe(
  Schema.brand("PatternYarnId"),
);
export type PatternYarnId = typeof PatternYarnId.Type;

export const ResourceId = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("ResourceId"));
export type ResourceId = typeof ResourceId.Type;

// The secret of a Shared Pattern's link: random, unguessable, and replaced
// each time the Pattern is shared again.
export const ShareToken = Schema.String.check(Schema.isMinLength(32), Schema.isMaxLength(64)).pipe(
  Schema.brand("ShareToken"),
);
export type ShareToken = typeof ShareToken.Type;

export const MAX_PATTERNS_PER_USER = 1000;
export const MAX_PATTERN_LINES = 1000;
export const MAX_PATTERN_ALIASES = 50;
export const MAX_PATTERN_YARNS = 20;
export const MAX_RESOURCES_PER_PATTERN = 50;
export const MAX_URL_LENGTH = 2000;

export const isUniqueBy = <A>(key: (item: A) => string, message: string) =>
  Schema.makeFilter(
    (items: ReadonlyArray<A>) => new Set(items.map(key)).size === items.length || message,
  );

// A Step names a yarn by its label and stops reading it at a comma.
export const PatternYarnLabel = ShortText.check(
  Schema.makeFilter((label) => !label.includes(",") || "a label cannot contain a comma"),
);

export const PatternYarn = Schema.Struct({
  id: PatternYarnId,
  label: PatternYarnLabel,
  weight: YarnWeight,
  color: Schema.OptionFromNullOr(ColorFamily),
});
export type PatternYarn = typeof PatternYarn.Type;

// In order: the first is the yarn in use when the Pattern starts. Labels are
// compared the way Steps read them, regardless of case and spacing.
const PatternYarns = Schema.Array(PatternYarn).check(
  Schema.isMaxLength(MAX_PATTERN_YARNS),
  isUniqueBy(({ id }) => id, "each id must appear once"),
  isUniqueBy(({ label }) => normalize(label), "each label must appear once"),
);

// A Pattern can be saved with errors (ADR 0003), so Steps and Aliases are
// only bounded in size here, not parsed.
const StepText = Schema.String.check(Schema.isMaxCodePoints(MAX_NOTES_LENGTH));

export const MAX_SECTION_IMAGES = 3;
export const MAX_SECTION_COUNT = 100;

// A Section is worked `count` times, as many as the pieces it makes (Legs × 4),
// and shows up to three of the Pattern's image Resources. Images refer to
// Resources by id: one removed, or not an image, is left out when read.
// Both default when absent, so earlier clients still save.
export const PatternLine = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("section"),
    id: SectionId,
    title: ShortText,
    count: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: MAX_SECTION_COUNT })).pipe(
      Schema.withDecodingDefaultKey(Effect.succeed(1)),
    ),
    images: Schema.Array(ResourceId)
      .check(
        Schema.isMaxLength(MAX_SECTION_IMAGES),
        isUniqueBy((id) => id, "each image must appear once"),
      )
      .pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
  }),
  Schema.Struct({
    kind: Schema.Literal("step"),
    id: StepId,
    text: StepText,
    repeat: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: MAX_COUNT })),
  }),
]);
export type PatternLine = typeof PatternLine.Type;

const PatternLines = Schema.Array(PatternLine).check(
  Schema.isMaxLength(MAX_PATTERN_LINES),
  isUniqueBy(({ id }) => id, "each id must appear once"),
);

const AliasName = Schema.String.check(Schema.isMaxCodePoints(MAX_TEXT_LENGTH));
const AliasCount = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: MAX_COUNT }));

// Defined by a sequence of Abbreviations or, failing that, by how many
// stitches it works and makes.
export const PatternAlias = Schema.Union([
  Schema.Struct({ name: AliasName, definition: StepText }),
  Schema.Struct({ name: AliasName, works: AliasCount, makes: AliasCount }),
]);
export type PatternAlias = typeof PatternAlias.Type;

const PatternAliases = Schema.Array(PatternAlias).check(Schema.isMaxLength(MAX_PATTERN_ALIASES));

// A Written Pattern holds Steps; a PDF Pattern is kept as its uploaded PDF,
// served by its own endpoint, and its Aliases, Pattern Yarns and lines stay
// empty.
export const PatternKind = Schema.Literals(["written", "pdf"]);
export type PatternKind = typeof PatternKind.Type;

const isHttpUrl = (url: string) => {
  try {
    return ["http:", "https:"].includes(new URL(url).protocol);
  } catch {
    return false;
  }
};

// A link the web can open as is: anything but http and https is refused, so
// that a `javascript:` or `data:` URL never reaches an `href`.
export const HttpUrl = Schema.String.check(
  Schema.isMaxLength(MAX_URL_LENGTH),
  Schema.makeFilter((url) => isHttpUrl(url) || "expected an http or https URL"),
);

const resourceFields = { id: ResourceId, title: Schema.OptionFromNullOr(ShortText) };

// A link, or a file served by its own endpoint. Added, renamed, reordered and
// removed one at a time, never through the Pattern's payloads.
export const Resource = Schema.Union([
  Schema.Struct({ ...resourceFields, kind: Schema.Literal("link"), url: HttpUrl }),
  Schema.Struct({ ...resourceFields, kind: Schema.Literal("file"), contentType: FileContentType }),
]);
export type Resource = typeof Resource.Type;

// A new Written Pattern is empty but for its name; an update replaces its
// whole document. Stitch counts are worked out by `analyzePattern`, never
// stored.
export class Pattern extends Model.Class<Pattern>("Pattern")({
  id: Model.UuidV7Insert(PatternId),
  // The owner is taken from the session, never from the payload, and cannot
  // change after creation.
  userId: Model.FieldOnly(["select", "insert"])(UserId),
  // Set by how the Pattern was made, `create` or `upload`.
  kind: Model.FieldOnly(["select", "insert", "json"])(PatternKind),
  name: ShortText,
  authorNotes: Model.FieldOption(Model.FieldExcept(["jsonCreate"])(Notes)),
  // A jsonb column, written as a JSON string since the driver cannot bind
  // objects or empty arrays, and read back already parsed.
  aliases: Model.Field({
    select: PatternAliases,
    insert: Schema.fromJsonString(PatternAliases),
    update: Schema.fromJsonString(PatternAliases),
    json: PatternAliases,
    jsonUpdate: PatternAliases,
  }),
  // Rows of their own tables, joined on every read and synced on update.
  yarns: Model.Field({ select: PatternYarns, json: PatternYarns, jsonUpdate: PatternYarns }),
  // Sections and Steps in order.
  lines: Model.Field({ select: PatternLines, json: PatternLines, jsonUpdate: PatternLines }),
  // Rows of their own table in order, joined on every read.
  resources: Model.FieldOnly(["select", "json"])(Schema.Array(Resource)),
  // Whether the reader is the owner; anyone else is a viewer of a Shared
  // Pattern and can change nothing but their own My notes.
  owned: Model.FieldOnly(["select", "json"])(Schema.Boolean),
  // The link's secret while the Pattern is shared, shown to its owner alone:
  // always none for a viewer.
  shareToken: Model.FieldOnly(["select", "json"])(Schema.OptionFromNullOr(ShareToken)),
  createdAt: Model.DateTimeInsertFromDate,
  updatedAt: Model.DateTimeUpdateFromDate,
}) {}

// A Pattern as the rows of a list show it.
export const PatternSummary = Schema.Struct(
  Struct.pick(Pattern.json.fields, ["id", "kind", "name", "owned", "createdAt", "updatedAt"]),
);
export type PatternSummary = typeof PatternSummary.Type;

// My notes on a Pattern, cleared by null or an empty text.
export const MyNotes = Schema.Struct({ notes: Schema.OptionFromNullOr(Notes) });
export type MyNotes = typeof MyNotes.Type;

export class PatternNotFound extends Schema.TaggedError<PatternNotFound>()(
  "PatternNotFound",
  { id: PatternId },
  { httpApiStatus: 404 },
) {}

// A share link that was revoked, replaced or never existed.
export class ShareLinkNotFound extends Schema.TaggedError<ShareLinkNotFound>()(
  "ShareLinkNotFound",
  {},
  { httpApiStatus: 404 },
) {}

export class PatternLimitReached extends Schema.TaggedError<PatternLimitReached>()(
  "PatternLimitReached",
  { limit: Schema.Int },
  { httpApiStatus: 409 },
) {}

// Steps, Sections, Pattern Yarns, Aliases or Progress other than done saved for a PDF Pattern.
export class NotAWrittenPattern extends Schema.TaggedError<NotAWrittenPattern>()(
  "NotAWrittenPattern",
  { id: PatternId },
  { httpApiStatus: 409 },
) {}

export class ResourceNotFound extends Schema.TaggedError<ResourceNotFound>()(
  "ResourceNotFound",
  { id: ResourceId },
  { httpApiStatus: 404 },
) {}

export class ResourceLimitReached extends Schema.TaggedError<ResourceLimitReached>()(
  "ResourceLimitReached",
  { limit: Schema.Int },
  { httpApiStatus: 409 },
) {}
