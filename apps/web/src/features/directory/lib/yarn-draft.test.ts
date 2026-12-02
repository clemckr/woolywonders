import { PhotoId } from "@woolywonders/core";
import { Option, Schema } from "effect";

import fr from "#/assets/i18n/fr.json";

import { addPhotos, movePhoto, newColorwayDraft, newYarnDraft, toSaveInput } from "./yarn-draft.ts";

const fiberNames = fr.directory.fibers;
const photoId = () => Schema.decodeSync(PhotoId)(crypto.randomUUID());
const file = (name: string, type = "image/jpeg") => new File(["x"], name, { type });

const valid = {
  ...newYarnDraft("Atelier Lune"),
  name: "Lune Coton",
  composition: "100 % coton",
  lengthMeters: "170",
  weightGrams: "",
  hookSizeMm: "3,5",
  colorways: [{ ...newColorwayDraft(), name: "Craie", colorFamily: "white" as const }],
};

test("builds the payload: decimal commas, empty numbers as none, trimmed text", () => {
  const result = toSaveInput({ ...valid, name: "  Lune Coton " }, fiberNames);
  assert(result._tag === "Valid");
  expect(result.payload).toMatchObject({
    brandName: "Atelier Lune",
    name: "Lune Coton",
    hookSizeMm: 3.5,
    lengthMeters: Option.some(170),
    weightGrams: Option.none(),
    composition: Option.some([{ fiber: "cotton", percentage: 100 }]),
  });
  expect(result.payload.colorways[0].exactColor).toEqual(Option.some("#b8afc0"));
});

test("names every invalid field", () => {
  const result = toSaveInput(
    {
      ...valid,
      brandName: " ",
      composition: "coton",
      lengthMeters: "0",
      hookSizeMm: "abc",
      colorways: [...valid.colorways, { ...newColorwayDraft(), exactColor: "#12" }],
    },
    fiberNames,
  );
  assert(result._tag === "Invalid");
  expect(result.errors).toEqual([
    "brandName",
    "composition",
    "lengthMeters",
    "hookSizeMm",
    "colorwaysIncomplete",
  ]);
  expect(toSaveInput({ ...valid, colorways: [] }, fiberNames)).toMatchObject({
    _tag: "Valid",
    payload: { colorways: [] },
  });
});

test("photo changes: removed saved photos, removed cover, new files", () => {
  const photo = file("b.jpg");
  const [removed, kept] = [photoId(), photoId()];
  const result = toSaveInput(
    {
      ...valid,
      savedCover: true,
      colorways: [
        {
          ...valid.colorways[0],
          savedCover: true,
          savedPhotoIds: [removed, kept],
          photos: [
            { id: kept, url: "/kept" },
            { url: "blob:b", file: photo },
          ],
        },
      ],
    },
    fiberNames,
  );
  assert(result._tag === "Valid");
  expect(result.cover).toBe(null);
  expect(result.colorways).toEqual([
    { cover: null, removedPhotoIds: [removed], newPhotos: [photo], photoOrder: [kept, photo] },
  ]);
});

test("moves a photo one place, and not past either end", () => {
  const [a, b, c] = ["a", "b", "c"].map((url) => ({ url }));
  expect(movePhoto([a, b, c], 0, 1)).toEqual([b, a, c]);
  expect(movePhoto([a, b, c], 2, -1)).toEqual([a, c, b]);
  expect(movePhoto([a, b, c], 0, -1)).toEqual([a, b, c]);
  expect(movePhoto([a, b, c], 2, 1)).toEqual([a, b, c]);
});

test("adding photos fills the cover first and stops at four", () => {
  const first = addPhotos({ photos: [] }, [file("a.jpg"), file("notes.txt", "text/plain")]);
  expect(first.cover?.file?.name).toBe("a.jpg");
  expect(first.photos).toEqual([]);
  const full = addPhotos(
    first,
    ["b", "c", "d", "e"].map((name) => file(`${name}.jpg`)),
  );
  expect(full.photos.map((p) => p.file?.name)).toEqual(["b.jpg", "c.jpg", "d.jpg"]);
  expect(full.ignored).toBe(1);
});
