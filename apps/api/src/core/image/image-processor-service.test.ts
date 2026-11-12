import { assert, layer } from "@effect/vitest";
import { Effect, Fiber } from "effect";
import sharp from "sharp";

import { ImageProcessor } from "#/core/image/image-processor-service.ts";

const blank = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "#c0ffee" } });

// A landscape photo taken with the camera turned 90°, so it displays as portrait.
const cameraPhoto = await blank(4000, 1000)
  .jpeg()
  .withMetadata({ orientation: 6 })
  .withExif({ IFD0: { Copyright: "Alice", Make: "Phone" } })
  .toBuffer();

// Live clock: the interruption test polls sharp in real time.
layer(ImageProcessor.layer, { excludeTestServices: true })("ImageProcessor", (it) => {
  it.effect("orients, resizes and strips metadata into WebP", () =>
    Effect.gen(function* () {
      const { image, thumbnail } = yield* (yield* ImageProcessor).process(cameraPhoto);

      const full = yield* Effect.promise(() => sharp(image).metadata());
      assert.strictEqual(full.format, "webp");
      assert.deepStrictEqual([full.width, full.height], [512, 2048]);
      assert.isUndefined(full.exif);
      assert.isUndefined(full.orientation);

      const thumb = yield* Effect.promise(() => sharp(thumbnail).metadata());
      assert.strictEqual(thumb.format, "webp");
      assert.deepStrictEqual([thumb.width, thumb.height], [128, 512]);
      assert.isUndefined(thumb.exif);
    }),
  );

  it.effect("does not enlarge small images", () =>
    Effect.gen(function* () {
      const small = yield* Effect.promise(() => blank(300, 200).png().toBuffer());
      const { image, thumbnail } = yield* (yield* ImageProcessor).process(small);
      for (const output of [image, thumbnail]) {
        const { width, height } = yield* Effect.promise(() => sharp(output).metadata());
        assert.deepStrictEqual([width, height], [300, 200]);
      }
    }),
  );

  it.effect("rejects bytes that are not an accepted image format", () =>
    Effect.gen(function* () {
      const svg = new TextEncoder().encode(
        `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>`,
      );
      for (const input of [new Uint8Array([1, 2, 3]), svg]) {
        const error = yield* (yield* ImageProcessor).process(input).pipe(Effect.flip);
        assert.strictEqual(error._tag, "InvalidImage");
      }
    }),
  );

  it.effect("rejects images above the pixel limit", () =>
    Effect.gen(function* () {
      const bomb = yield* Effect.promise(() => blank(10_001, 10_001).png().toBuffer());
      const error = yield* (yield* ImageProcessor).process(bomb).pipe(Effect.flip);
      assert.strictEqual(error._tag, "InvalidImage");
    }),
  );

  // Otherwise a client disconnecting releases the permit while libvips keeps
  // decoding, and the next upload runs on top of it.
  it.effect("holds its permit until sharp finishes when interrupted", () =>
    Effect.gen(function* () {
      const noisy = yield* Effect.promise(() =>
        sharp({
          create: {
            width: 6000,
            height: 4000,
            channels: 3,
            background: "#000",
            noise: { type: "gaussian", mean: 128, sigma: 30 },
          },
        })
          .png()
          .toBuffer(),
      );
      const fiber = yield* Effect.forkChild((yield* ImageProcessor).process(noisy));
      while (sharp.counters().process === 0) yield* Effect.sleep("1 millis");
      yield* Fiber.interrupt(fiber);
      assert.strictEqual(sharp.counters().process, 0);
    }),
  );
});
