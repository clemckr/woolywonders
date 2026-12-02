import type {
  ColorFamily,
  Colorway,
  ColorwayId,
  Fiber,
  FullYarnPayload,
  PhotoId,
  YarnListItem,
  YarnWeight,
} from "@woolywonders/core";

import { ExactColor, HookSizeMm } from "@woolywonders/core";
import { Option, Schema } from "effect";

import {
  colorFamilyColors,
  formatComposition,
  parseComposition,
} from "#/features/directory/lib/form-values.ts";

type ColorwayJson = typeof Colorway.json.Type;
type FiberNames = Record<typeof Fiber.Type, string>;

// A photo shown in the form: already saved (`id` for extra photos), or a
// picked `file` previewed through an object URL until the save uploads it.
export interface PhotoDraft {
  readonly url: string;
  readonly id?: PhotoId;
  readonly file?: File;
}

export interface ColorwayDraft {
  readonly key: string;
  readonly id?: ColorwayId;
  readonly name: string;
  readonly colorFamily: typeof ColorFamily.Type | "";
  // As typed: a `#rrggbb` code, empty for none, or invalid until fixed.
  readonly exactColor: string;
  readonly notes: string;
  readonly cover?: PhotoDraft | undefined;
  readonly photos: ReadonlyArray<PhotoDraft>;
  // What the server has, to tell removals apart.
  readonly savedCover: boolean;
  readonly savedPhotoIds: ReadonlyArray<PhotoId>;
}

export interface YarnDraft {
  readonly brandName: string;
  readonly name: string;
  readonly composition: string;
  readonly weight: typeof YarnWeight.Type;
  readonly lengthMeters: string;
  readonly weightGrams: string;
  readonly hookSizeMm: string;
  readonly notes: string;
  readonly cover?: PhotoDraft | undefined;
  readonly savedCover: boolean;
  readonly colorways: ReadonlyArray<ColorwayDraft>;
}

// `photos` with the one at `index` moved by `delta` places.
export const movePhoto = (photos: ReadonlyArray<PhotoDraft>, index: number, delta: -1 | 1) => {
  const next = [...photos];
  const target = index + delta;
  const [moved] = next.splice(index, 1);
  if (moved && target >= 0 && target <= next.length) next.splice(target, 0, moved);
  else if (moved) next.splice(index, 0, moved);
  return next;
};

// The photos can be reordered only when all of them are the colorway's own:
// a catalog colorway's are shown, not stored, until it has its own.
export const canReorderPhotos = (colorway: Pick<ColorwayDraft, "photos" | "savedPhotoIds">) =>
  colorway.photos.length > 1 &&
  colorway.photos.every((photo) => !photo.id || colorway.savedPhotoIds.includes(photo.id));

export const MAX_PHOTOS_PER_COLORWAY = 4;

let keys = 0;
const nextKey = () => `new-${(keys += 1)}`;

export const newColorwayDraft = (): ColorwayDraft => ({
  key: nextKey(),
  name: "",
  colorFamily: "",
  exactColor: "#b8afc0",
  notes: "",
  photos: [],
  savedCover: false,
  savedPhotoIds: [],
});

export const newYarnDraft = (brandName: string): YarnDraft => ({
  brandName,
  name: "",
  composition: "",
  weight: "medium",
  lengthMeters: "",
  weightGrams: "",
  hookSizeMm: "4",
  notes: "",
  savedCover: false,
  colorways: [],
});

// Photos that come from a linked catalog entry can't be removed from here.
const ownCover = (photo: Option.Option<string>, fromCatalog: boolean) =>
  Option.isSome(photo) && !fromCatalog;

// A number input only takes "3.5", never a localized "3,5".
const numberText = (value: Option.Option<number>) =>
  Option.match(value, { onNone: () => "", onSome: String });

export const yarnDraftOf = (
  item: typeof YarnListItem.Type,
  colorways: ReadonlyArray<ColorwayJson>,
  fiberNames: FiberNames,
  locale: string | undefined,
): YarnDraft => {
  const { yarn } = item;
  return {
    brandName: item.brandName,
    name: yarn.name,
    composition: Option.match(yarn.composition, {
      onNone: () => "",
      onSome: (fibers) => formatComposition(fibers, fiberNames, locale),
    }),
    weight: yarn.weight,
    lengthMeters: numberText(yarn.lengthMeters),
    weightGrams: numberText(yarn.weightGrams),
    hookSizeMm: String(yarn.hookSizeMm),
    notes: Option.getOrElse(yarn.notes, () => ""),
    cover: Option.match(yarn.coverPhoto, { onNone: () => undefined, onSome: (url) => ({ url }) }),
    savedCover: ownCover(yarn.coverPhoto, yarn.coverPhotoFromCatalog),
    colorways: colorways.map((colorway) => ({
      key: colorway.id,
      id: colorway.id,
      name: colorway.name,
      colorFamily: colorway.colorFamily,
      exactColor: Option.getOrElse(colorway.exactColor, () => ""),
      notes: Option.getOrElse(colorway.notes, () => ""),
      cover: Option.match(colorway.coverPhoto, {
        onNone: () => undefined,
        onSome: (url) => ({ url }),
      }),
      photos: colorway.photos.map(({ id, url }) => ({ id, url })),
      savedCover: ownCover(colorway.coverPhoto, colorway.coverPhotoFromCatalog),
      savedPhotoIds: colorway.photosFromCatalog ? [] : colorway.photos.map(({ id }) => id),
    })),
  };
};

const decodeExactColor = Schema.decodeUnknownOption(ExactColor);
const decodeHookSize = Schema.decodeUnknownOption(HookSizeMm);
const decodePositive = Schema.decodeUnknownOption(Schema.Finite.check(Schema.isGreaterThan(0)));

// "5b2a4e" and "#5B2A4E" alike; `None` when empty or not a code.
export const exactColorOf = (text: string) => {
  const trimmed = text.trim();
  return decodeExactColor(trimmed.startsWith("#") ? trimmed : `#${trimmed}`);
};

// What the swatch shows: the exact color, else the family's.
export const swatchColor = (colorway: Pick<ColorwayDraft, "exactColor" | "colorFamily">) =>
  Option.getOrElse(exactColorOf(colorway.exactColor), () =>
    colorway.colorFamily ? colorFamilyColors[colorway.colorFamily] : "var(--surface-sunken)",
  );

// "3,5" as well as "3.5".
const parseDecimal = (text: string) => Number(text.trim().replace(",", "."));

const optionalText = (text: string) => (text.trim() ? Option.some(text.trim()) : Option.none());

export type DraftError =
  | "brandName"
  | "name"
  | "composition"
  | "lengthMeters"
  | "weightGrams"
  | "hookSizeMm"
  | "colorwaysIncomplete";

// `undefined` keeps a cover, `null` removes it, a `File` replaces it.
const coverChange = (cover: PhotoDraft | undefined, savedCover: boolean) =>
  cover ? cover.file : savedCover ? null : undefined;

// The edit form's draft as `saveYarnForm` input, or what's wrong with it.
export const toSaveInput = (draft: YarnDraft, fiberNames: FiberNames) => {
  const errors: Array<DraftError> = [];
  const optionalPositive = (text: string, error: DraftError) => {
    if (!text.trim()) return Option.none();
    const value = decodePositive(parseDecimal(text));
    if (Option.isNone(value)) errors.push(error);
    return value;
  };

  if (!draft.brandName.trim()) errors.push("brandName");
  if (!draft.name.trim()) errors.push("name");
  const composition = draft.composition.trim()
    ? parseComposition(draft.composition, fiberNames)
    : Option.none();
  if (draft.composition.trim() && Option.isNone(composition)) errors.push("composition");
  const lengthMeters = optionalPositive(draft.lengthMeters, "lengthMeters");
  const weightGrams = optionalPositive(draft.weightGrams, "weightGrams");
  const hookSizeMm = decodeHookSize(parseDecimal(draft.hookSizeMm));
  if (Option.isNone(hookSizeMm)) errors.push("hookSizeMm");

  const colorways = draft.colorways.map((colorway) => {
    const exactColor = exactColorOf(colorway.exactColor);
    const { colorFamily } = colorway;
    if (
      !colorway.name.trim() ||
      colorFamily === "" ||
      (colorway.exactColor.trim() !== "" && Option.isNone(exactColor))
    )
      return Option.none();
    return Option.some({
      ...(colorway.id && { id: colorway.id }),
      name: colorway.name.trim(),
      colorFamily,
      exactColor,
      notes: optionalText(colorway.notes),
    });
  });
  const complete = colorways.flatMap((colorway) => Option.toArray(colorway));
  if (complete.length < colorways.length) errors.push("colorwaysIncomplete");

  if (errors.length > 0 || Option.isNone(hookSizeMm)) return { _tag: "Invalid", errors } as const;

  const payload: typeof FullYarnPayload.Type = {
    brandName: draft.brandName.trim(),
    name: draft.name.trim(),
    composition,
    weight: draft.weight,
    lengthMeters,
    weightGrams,
    hookSizeMm: hookSizeMm.value,
    notes: optionalText(draft.notes),
    colorways: complete,
  };
  return {
    _tag: "Valid",
    payload,
    cover: coverChange(draft.cover, draft.savedCover),
    colorways: draft.colorways.map((colorway) => ({
      cover: coverChange(colorway.cover, colorway.savedCover),
      removedPhotoIds: colorway.savedPhotoIds.filter(
        (id) => !colorway.photos.some((photo) => photo.id === id),
      ),
      newPhotos: colorway.photos.flatMap((photo) => (photo.file ? [photo.file] : [])),
      // Saved photos by id, new ones by their file, in the form's order.
      photoOrder: colorway.photos.flatMap((photo) => {
        const entry = photo.file ?? photo.id;
        return entry ? [entry] : [];
      }),
    })),
  } as const;
};

// Adds picked images to a colorway's photos, the first one as the cover if
// it has none, up to `max` with the cover. Also returns how many didn't fit.
// A saved extra photo never becomes the cover: the API can't promote one.
export const addPhotos = (
  colorway: Pick<ColorwayDraft, "cover" | "photos">,
  files: ReadonlyArray<File>,
  max = MAX_PHOTOS_PER_COLORWAY,
) => {
  // ponytail: object URLs are never revoked; a few previews per edit don't matter.
  const added = files
    .filter((file) => file.type.startsWith("image/"))
    .map((file): PhotoDraft => ({ url: URL.createObjectURL(file), file }));
  const cover = colorway.cover ?? added[0];
  const extras = [...colorway.photos, ...(colorway.cover ? added : added.slice(1))];
  const room = max - (cover ? 1 : 0);
  return { cover, photos: extras.slice(0, room), ignored: Math.max(0, extras.length - room) };
};
