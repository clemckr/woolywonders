// Scrapes a brand's yarns and colorways from phildar.com, which sells Phildar
// and Pingouin, into data/catalogs/<brand>.json, as the JSON encoding of the
// catalog models.
//
// Each listing entry is a colorway. Its photos come from the product page,
// whose colors are listed alphabetically; the yarn's cover photo is the first
// color's. Photos are phildar.com URLs, to be stored on import.
//
// Usage: pnpm catalog:phildar, pnpm catalog:pingouin
/* oxlint-disable no-await-in-loop -- one request at a time, to go easy on phildar.com */
import type { ColorFamily, Fiber, YarnWeight } from "@woolywonders/core";

import {
  Catalog,
  CatalogColorway,
  CatalogYarn,
  MAX_COLORWAY_PHOTOS,
  Notes,
} from "@woolywonders/core";
import { Schema } from "effect";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const ORIGIN = "https://www.phildar.com";
const brand = Schema.decodeUnknownSync(Schema.Literals(["Phildar", "Pingouin"]))(process.argv[2]);
const key = brand.toLowerCase();
const LISTING = `${ORIGIN}/c/fils-et-laines/f/brand/${brand}`;
const USER_AGENT = "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/130 Safari/537.36";
const output = join(import.meta.dirname, "..", `data/catalogs/${key}.json`);

// The fields used, out of phildar.com's page data.
const ListedSku = Schema.Struct({
  sku: Schema.Int,
  slug: Schema.String,
  brand: Schema.String,
  productName: Schema.String,
  colorName: Schema.String,
  baseColorName: Schema.String,
  typologyWeb: Schema.String,
  hookNumber: Schema.NullOr(Schema.String),
  needleNumber: Schema.NullOr(Schema.String),
  // Used when the product page leaves the colorway out.
  assets: Schema.optional(Schema.Array(Schema.String)),
});
type ListedSku = typeof ListedSku.Type;

const Product = Schema.Struct({
  slug: Schema.String,
  productCode: Schema.String,
  productName: Schema.String,
  weight: Schema.NullOr(Schema.String),
  metrage: Schema.NullOr(Schema.String),
  modelComposition: Schema.NullOr(Schema.Record(Schema.String, Schema.Int)),
  description: Schema.NullOr(Schema.String),
});

const Variant = Schema.Struct({
  sku: Schema.Int,
  slug: Schema.String,
  assets: Schema.Array(Schema.String),
});

const fetchText = async (url: string): Promise<string> => {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, { headers: { "user-agent": USER_AGENT } });
    if (response.ok) return response.text();
    if (attempt === 3) throw new Error(`${response.status} ${url}`);
    await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
  }
};

const decodeJsonString = Schema.decodeSync(Schema.fromJsonString(Schema.String));

// The page data lives in Next's RSC payload, as JSON string literals.
const payload = (html: string) =>
  [...html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)]
    .map((match) => decodeJsonString(match[1] ?? '""'))
    .join("");

// Every JSON object starting with `marker`, parsed by matching braces.
const objectsAt = (text: string, marker: string): Array<unknown> => {
  const found: Array<unknown> = [];
  for (let start = text.indexOf(marker); start !== -1; start = text.indexOf(marker, start + 1)) {
    let depth = 0;
    let inString = false;
    for (let i = start; i < text.length; i++) {
      const c = text[i];
      if (inString) {
        if (c === "\\") i++;
        else if (c === '"') inString = false;
      } else if (c === '"') inString = true;
      else if (c === "{") depth++;
      else if (c === "}" && --depth === 0) {
        found.push(JSON.parse(text.slice(start, i + 1)));
        break;
      }
    }
  }
  return found;
};

// Stable UUIDs (v5 layout), so scraping again keeps the ids imports link to.
const uuid = (name: string) => {
  const h = createHash("sha1").update(`${key}:${name}`).digest("hex");
  const variant = ((parseInt(h.charAt(16), 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

const photo = (asset: string) => ({
  id: uuid(`photo:${asset}`),
  url: `https://pics.happywool.com/product/${asset}.jpg`,
});

const FIBERS: Record<string, typeof Fiber.Type> = {
  LAINE: "wool",
  "LAINE VIERGE": "wool",
  "LAINE PEIGNEE": "wool",
  "LAINE D'AGNEAU": "wool",
  "LAINE (MERINOS)": "merino",
  MOHAIR: "mohair",
  "KID MOHAIR": "mohair",
  ALPAGA: "alpaca",
  "BABY ALPAGA": "alpaca",
  CACHEMIRE: "cashmere",
  ANGORA: "angora",
  SOIE: "silk",
  COTON: "cotton",
  LIN: "linen",
  "VISCOSE BAMBOU": "bamboo",
  VISCOSE: "viscose",
  ACRYLIQUE: "acrylic",
  POLYAMIDE: "nylon",
  POLYESTER: "polyester",
  "POLYESTER METALLISE": "metallic",
  "FIBRES METALLISEES": "metallic",
};

const composition = (model: typeof Product.Type.modelComposition) => {
  const byFiber = new Map<typeof Fiber.Type, number>();
  for (const [name, percentage] of Object.entries(model ?? {})) {
    const fiber = FIBERS[name] ?? "other";
    byFiber.set(fiber, (byFiber.get(fiber) ?? 0) + percentage);
  }
  const [first, ...rest] = [...byFiber].map(([fiber, percentage]) => ({ fiber, percentage }));
  const total = [first, ...rest].reduce((sum, fiber) => sum + (fiber?.percentage ?? 0), 0);
  return first && total === 100 ? ([first, ...rest] as const) : null;
};

const FAMILIES: Record<string, typeof ColorFamily.Type> = {
  BLANC: "white",
  JAUNE: "yellow",
  ORANGE: "orange",
  ROUGE: "red",
  ROSE: "pink",
  VIOLET: "purple",
  BLEU: "blue",
  VERT: "green",
  MARRON: "brown",
  GRIS: "gray",
  NOIR: "black",
  MULTICOLORE: "multicolor",
  "VERT ANIS": "green",
  PERLE: "gray",
};

// ponytail: phildar.com only gives a base color, refined by a few name keywords;
// no exact colors.
const colorFamily = ({ baseColorName, colorName }: ListedSku): typeof ColorFamily.Type =>
  /ECRU|CR[EÈ]ME|IVOIRE|NATUREL|VANILLE/.test(colorName)
    ? "white"
    : /BEIGE|SABLE|GR[EÈ]GE|FICELLE/.test(colorName)
      ? "brown"
      : /TURQUOISE|LAGON|CANARD/.test(colorName)
        ? "blue"
        : (FAMILIES[baseColorName] ?? "multicolor");

const sentenceCase = (text: string) => text.charAt(0) + text.slice(1).toLocaleLowerCase("fr");

const isNotes = Schema.is(Notes);
const notes = (html: string | null) => {
  const text = (html ?? "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text && isNotes(text) ? text : null;
};

const positive = (value: string | null) => (Number(value) > 0 ? Number(value) : null);

// The Craft Yarn Council's recommended metric hook ranges. They share their
// bounds, which go to the heavier weight.
const weightOf = (hookSizeMm: number): typeof YarnWeight.Type =>
  hookSizeMm < 2.25
    ? "lace"
    : hookSizeMm < 3.5
      ? "superFine"
      : hookSizeMm < 4.5
        ? "fine"
        : hookSizeMm < 5.5
          ? "light"
          : hookSizeMm < 6.5
            ? "medium"
            : hookSizeMm < 9
              ? "bulky"
              : hookSizeMm < 15
                ? "superBulky"
                : "jumbo";

// Lots, boxes and bags of mini skeins are sold next to the yarns.
const isYarn = (sku: ListedSku) =>
  sku.typologyWeb === "yarn" && !/^(lot|bo[iî]te|sachet)\b/i.test(sku.productName);

const skus = new Map<number, ListedSku>();
for (let page = 1; ; page++) {
  const html = await fetchText(page === 1 ? `${LISTING}.html` : `${LISTING}/page/${page}.html`);
  const before = skus.size;
  for (const sku of objectsAt(payload(html), '{"sku":').filter(Schema.is(ListedSku))) {
    if (sku.brand === brand) skus.set(sku.sku, sku);
  }
  console.log(`Listing page ${page}: ${skus.size} colorways`);
  if (skus.size === before) break;
}

const catalog = { id: uuid("catalog"), name: brand, notes: null };
const yarns: Array<typeof CatalogYarn.json.Encoded> = [];
const colorways: Array<typeof CatalogColorway.json.Encoded> = [];
for (const slug of new Set([...skus.values()].filter(isYarn).map((sku) => sku.slug))) {
  const text = payload(await fetchText(`${ORIGIN}/p/${slug}.html`));
  const product = objectsAt(text, '{"ean":')
    .filter(Schema.is(Product))
    .find((object) => object.slug === slug);
  if (!product) throw new Error(`No product data on ${slug}`);
  const assets = new Map(
    objectsAt(text, '{"name":')
      .filter(Schema.is(Variant))
      .filter((variant) => variant.slug === slug)
      .map((variant) => [variant.sku, variant.assets]),
  );
  const assetsOf = (sku: ListedSku) => {
    const [cover, ...rest] = assets.get(sku.sku) ?? sku.assets ?? [];
    if (!cover) throw new Error(`No photos for ${slug} ${sku.colorName}`);
    return { cover: photo(cover).url, photos: rest.slice(0, MAX_COLORWAY_PHOTOS).map(photo) };
  };

  const [first, ...others] = [...skus.values()]
    .filter((sku) => sku.slug === slug && isYarn(sku))
    .toSorted((a, b) => a.colorName.localeCompare(b.colorName, "fr"));
  if (!first) continue;
  const yarnId = uuid(`yarn:${product.productCode}`);
  const weightKg = positive(product.weight);
  const hookSizeMm = Number((first.hookNumber ?? first.needleNumber ?? "").replace(",", "."));
  yarns.push({
    id: yarnId,
    catalogId: catalog.id,
    name: product.productName.trim(),
    hookSizeMm,
    weight: weightOf(hookSizeMm),
    weightGrams: weightKg && Math.round(weightKg * 10_000) / 10,
    lengthMeters: positive(product.metrage),
    composition: composition(product.modelComposition),
    coverPhoto: assetsOf([first, ...others].find((sku) => assets.has(sku.sku)) ?? first).cover,
    notes: notes(product.description),
  });
  for (const sku of [first, ...others]) {
    const { cover, photos } = assetsOf(sku);
    colorways.push({
      id: uuid(`colorway:${sku.sku}`),
      yarnId,
      name: sentenceCase(sku.colorName.trim()),
      colorFamily: colorFamily(sku),
      exactColor: null,
      coverPhoto: cover,
      photos,
      notes: null,
    });
  }
  console.log(`${product.productName}: ${others.length + 1} colorways`);
}

Schema.decodeSync(Catalog.json)(catalog);
yarns.forEach((yarn) => Schema.decodeSync(CatalogYarn.json)(yarn));
colorways.forEach((colorway) => Schema.decodeSync(CatalogColorway.json)(colorway));

writeFileSync(output, `${JSON.stringify({ catalog, yarns, colorways }, null, 2)}\n`);
console.log(`Wrote ${yarns.length} yarns and ${colorways.length} colorways to ${output}`);
