import { InvalidImage } from "@woolywonders/core";
import { Context, Effect, Layer, Semaphore } from "effect";
import sharp from "sharp";

export interface ProcessedImage {
  readonly image: Uint8Array;
  readonly thumbnail: Uint8Array;
}

const IMAGE_SIZE = 2048;
const THUMBNAIL_SIZE = 512;
// sharp's default, 1-100.
const WEBP_QUALITY = 80;
// Covers 48MP and 108MP phone photos; anything larger is likely a
// decompression bomb (a tiny PNG that decodes to hundreds of MB).
const MAX_INPUT_PIXELS = 100_000_000;
// Whole seconds only.
const TIMEOUT_SECONDS = 10;
// Each decode occupies one thread of libuv's pool (UV_THREADPOOL_SIZE, 4 by
// default), which file system and DNS calls share: keep this below it or
// raise the pool size alongside.
// ponytail: fixed limit, read it from Config if instance sizes start to vary.
const MAX_CONCURRENT_DECODES = 2;

// sharp also decodes SVG, PDF, TIFF and GIF, which photo uploads have no
// business reaching. AVIF reports as "heif".
const ACCEPTED_FORMATS: ReadonlySet<string> = new Set(["jpeg", "png", "webp", "heif"]);

const attempt = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({
    try: run,
    catch: (error) => new InvalidImage({ message: String(error) }),
  });

// Applies the EXIF orientation to the pixels, then drops all metadata (EXIF,
// GPS, XMP), which sharp does unless told to keep it.
const toWebp = (input: Uint8Array, size: number) =>
  attempt(() =>
    sharp(input, { autoOrient: true, limitInputPixels: MAX_INPUT_PIXELS })
      .timeout({ seconds: TIMEOUT_SECONDS })
      .resize(size, size, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer(),
  );

// Turns an uploaded photo into a WebP that fits in 2048px and a 512px
// thumbnail for lists.
export class ImageProcessor extends Context.Service<
  ImageProcessor,
  {
    process(input: Uint8Array): Effect.Effect<ProcessedImage, InvalidImage>;
  }
>()("woolywonders/api/core/image/ImageProcessor") {
  static readonly layer = Layer.effect(
    ImageProcessor,
    Effect.gen(function* () {
      const decodes = yield* Semaphore.make(MAX_CONCURRENT_DECODES);
      return ImageProcessor.of({
        process: Effect.fn("ImageProcessor.process")(
          function* (input: Uint8Array) {
            const { format } = yield* attempt(() => sharp(input).metadata());
            if (!ACCEPTED_FORMATS.has(format)) {
              return yield* new InvalidImage({ message: `unsupported image format ${format}` });
            }
            // Deriving the thumbnail from the resized image decodes the
            // original once and keeps each photo on a single thread.
            const image = yield* toWebp(input, IMAGE_SIZE);
            const thumbnail = yield* toWebp(image, THUMBNAIL_SIZE);
            return { image, thumbnail };
          },
          // sharp cannot be cancelled, so a client disconnecting mid-decode
          // must not release the permit while libvips is still working.
          Effect.uninterruptible,
          Semaphore.withPermit(decodes),
        ),
      });
    }),
  );
}
