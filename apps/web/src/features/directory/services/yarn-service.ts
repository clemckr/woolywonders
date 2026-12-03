import type {
  Brand,
  Colorway,
  FullYarnPayload,
  PhotoId,
  Yarn,
  YarnId,
  YarnListParams,
} from "@woolywonders/core";

import { ExactColor, MAX_PAGE_LIMIT } from "@woolywonders/core";
import { Context, Effect, Layer, Option, Schema } from "effect";

import { colorFamilyFromExactColor } from "#/features/directory/lib/form-values.ts";
import { ApiClient } from "#/lib/api-client.ts";

type BrandJson = typeof Brand.json.Type;
type YarnJson = typeof Yarn.json.Type;
type ColorwayJson = typeof Colorway.json.Type;

// ponytail: only the first page of each list, so search, counts and the brand
// picker cover at most MAX_PAGE_LIMIT items; page through once users get there.
const firstPage = { limit: MAX_PAGE_LIMIT, offset: 0 };

const decodeExactColor = Schema.decodeUnknownOption(ExactColor);

// The multipart body of the photo endpoints.
const upload = (file: File) => {
  const body = new FormData();
  body.append("file", file);
  return body;
};

// Brands, yarns and colorways through the `/api` endpoints. Failures keep
// their API error's tag, e.g. `BrandNameTaken`, which the forms translate.
export class YarnService extends Context.Service<YarnService>()(
  "woolywonders/web/features/directory/YarnService",
  {
    make: Effect.gen(function* () {
      const api = yield* ApiClient;

      const listBrands = api.brands.list({ query: firstPage });
      // The first page by default, for pickers outside the directory.
      const listYarns = (query: YarnListParams = firstPage) => api.yarns.list({ query });
      const listColorways = (yarnId: YarnId) =>
        api.colorways.list({ query: { yarnId, ...firstPage } });

      // Creates a brand, or renames `brand` when given.
      const saveBrand = Effect.fnUntraced(function* (input: {
        brand: BrandJson | undefined;
        name: string;
      }) {
        const { brand, name } = input;
        return brand
          ? yield* api.brands.update({
              params: { id: brand.id },
              payload: { name, notes: brand.notes },
            })
          : yield* api.brands.create({ payload: { name, notes: Option.none() } });
      });

      const removeBrand = (id: BrandJson["id"]) => api.brands.remove({ params: { id } });

      // Creates a yarn, or updates `yarn` when given.
      const saveYarn = Effect.fnUntraced(function* (input: {
        yarn: YarnJson | undefined;
        payload: typeof Yarn.jsonCreate.Type;
      }) {
        const { yarn, payload } = input;
        return yarn
          ? yield* api.yarns.update({ params: { id: yarn.id }, payload })
          : yield* api.yarns.create({ payload });
      });

      // Saves the edit form at once: brand by name, yarn and its colorways.
      // Creates the yarn unless `id` is given. Colorways come back in payload
      // order, so photos can then be uploaded to the new ones.
      const saveFullYarn = Effect.fnUntraced(function* (input: {
        id: YarnId | undefined;
        payload: typeof FullYarnPayload.Type;
      }) {
        const { id, payload } = input;
        return id
          ? yield* api.yarns.updateFull({ params: { id }, payload })
          : yield* api.yarns.createFull({ payload });
      });

      const removeYarn = (id: YarnJson["id"]) => api.yarns.remove({ params: { id } });

      // Adds a colorway to `yarnId`, or updates `colorway` when given.
      const saveColorway = Effect.fnUntraced(function* (input: {
        yarnId: YarnId;
        colorway: ColorwayJson | undefined;
        name: string;
        exactColor: string;
      }) {
        const { colorway } = input;
        // The form's exact color validator only lets valid codes through.
        const exactColor = decodeExactColor(input.exactColor).pipe(
          Option.getOrElse(() => "#9a958c"),
        );
        const payload = {
          name: input.name,
          exactColor: Option.some(exactColor),
          // Not part of the form, so kept unless the exact color changed.
          colorFamily:
            colorway && Option.contains(colorway.exactColor, exactColor)
              ? colorway.colorFamily
              : colorFamilyFromExactColor(exactColor),
          notes: colorway?.notes ?? Option.none(),
        };
        return colorway
          ? yield* api.colorways.update({ params: { id: colorway.id }, payload })
          : yield* api.colorways.create({ payload: { ...payload, yarnId: input.yarnId } });
      });

      const setCoverPhoto = (id: ColorwayJson["id"], file: File) =>
        api.colorways.setCoverPhoto({ params: { id }, payload: upload(file) });

      const removeColorway = (id: ColorwayJson["id"]) => api.colorways.remove({ params: { id } });

      // The edit form: `saveFullYarn`, then its photo changes. `undefined`
      // keeps a cover, `null` removes it, a `File` replaces it. `colorways`
      // follows the payload's order. A failed upload doesn't undo the save:
      // the yarn comes back with the photo error beside it.
      const saveYarnForm = Effect.fnUntraced(function* (input: {
        id: YarnId | undefined;
        payload: typeof FullYarnPayload.Type;
        cover: File | null | undefined;
        colorways: ReadonlyArray<{
          cover: File | null | undefined;
          removedPhotoIds: ReadonlyArray<PhotoId>;
          newPhotos: ReadonlyArray<File>;
          photoOrder: ReadonlyArray<PhotoId | File>;
        }>;
      }) {
        const saved = yield* saveFullYarn(input);
        const yarnId = saved.yarn.id;
        const photos = Effect.gen(function* () {
          if (input.cover === null) yield* api.yarns.removeCoverPhoto({ params: { id: yarnId } });
          if (input.cover)
            yield* api.yarns.setCoverPhoto({
              params: { id: yarnId },
              payload: upload(input.cover),
            });
          yield* Effect.forEach(saved.colorways, (colorway, index) => {
            const changes = input.colorways[index];
            if (!changes) return Effect.void;
            const id = colorway.id;
            return Effect.gen(function* () {
              let order = colorway.photos.map((photo) => photo.id);
              yield* Effect.forEach(changes.removedPhotoIds, (photoId) =>
                api.colorways.removePhoto({ params: { id, photoId } }).pipe(
                  Effect.tap((removed) =>
                    Effect.sync(() => {
                      order = removed.photos.map((photo) => photo.id);
                    }),
                  ),
                ),
              );
              if (changes.cover === null) yield* api.colorways.removeCoverPhoto({ params: { id } });
              if (changes.cover)
                yield* api.colorways.setCoverPhoto({
                  params: { id },
                  payload: upload(changes.cover),
                });
              // Each upload comes back with the photos so far: the last is the new one.
              const uploaded = new Map<File, PhotoId>();
              yield* Effect.forEach(changes.newPhotos, (file) =>
                api.colorways.addPhoto({ params: { id }, payload: upload(file) }).pipe(
                  Effect.tap((added) =>
                    Effect.sync(() => {
                      order = added.photos.map((photo) => photo.id);
                      const last = order.at(-1);
                      if (last) uploaded.set(file, last);
                    }),
                  ),
                ),
              );
              const wanted = changes.photoOrder.flatMap((entry) => {
                const photoId = entry instanceof File ? uploaded.get(entry) : entry;
                return photoId ? [photoId] : [];
              });
              if (wanted.length > 1 && wanted.some((photoId, place) => photoId !== order[place]))
                yield* api.colorways.setPhotoOrder({ params: { id }, payload: { photos: wanted } });
            });
          });
        });
        const photoError = yield* photos.pipe(
          Effect.as(undefined),
          Effect.catch((error) => Effect.succeed(error)),
        );
        return { yarn: saved.yarn, photoError };
      });

      return {
        saveYarnForm,
        listBrands,
        listYarns,
        listColorways,
        saveBrand,
        removeBrand,
        saveYarn,
        saveFullYarn,
        removeYarn,
        saveColorway,
        setCoverPhoto,
        removeColorway,
      };
    }),
  },
) {
  static readonly layer = Layer.effect(YarnService, YarnService.make).pipe(
    Layer.provide(ApiClient.layer),
  );
}
