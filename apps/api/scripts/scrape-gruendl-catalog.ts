// Scrapes Gründl yarns and colorways from gruendl.com, a Shopify store, into
// data/catalogs/gruendl.json, as the JSON encoding of the catalog models.
//
// Each product is a yarn and each variant a colorway. Colorway photos are the
// product images named after the variant's SKU; specs come from the page's
// description meta tag. Photos are Shopify CDN URLs, to be stored on import.
//
// Usage: pnpm catalog:scrape:gruendl
/* oxlint-disable no-await-in-loop -- one request at a time, to go easy on gruendl.com */
import type { ColorFamily } from "@woolywonders/core";

import { Catalog, CatalogColorway, CatalogYarn, MAX_COLORWAY_PHOTOS } from "@woolywonders/core";
import { Schema } from "effect";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  composition,
  fetchText,
  notes,
  sentenceCase,
  stableUuid,
  weightOf,
} from "./catalog-scraping.ts";

const ORIGIN = "https://www.gruendl.com/fr/products";
// Add a product's handle, from its URL, to scrape it too.
const HANDLES = ["cotton-quick-uni"];
const output = join(import.meta.dirname, "..", "data/catalogs/gruendl.json");

const uuid = (name: string) => stableUuid(`gruendl:${name}`);

// The fields used, out of Shopify's /products/<handle>.js.
const Product = Schema.Struct({
  title: Schema.String,
  description: Schema.String,
  featured_image: Schema.String,
  images: Schema.Array(Schema.String),
  variants: Schema.Array(
    Schema.Struct({
      title: Schema.String,
      sku: Schema.String,
      featured_image: Schema.NullOr(Schema.Struct({ src: Schema.String })),
    }),
  ),
});
const decodeProduct = Schema.decodeSync(Schema.fromJsonString(Product));

// By the color name's first word, Gründl giving no color data.
const FAMILIES: Record<string, typeof ColorFamily.Type> = {
  blanc: "white",
  crème: "white",
  coquille: "white",
  gris: "gray",
  noir: "black",
  sable: "brown",
  beige: "brown",
  nu: "brown",
  caramel: "brown",
  chocolat: "brown",
  café: "brown",
  bronze: "brown",
  rouge: "red",
  bordeaux: "red",
  rose: "pink",
  vieux: "pink",
  quartz: "pink",
  framboise: "pink",
  orange: "orange",
  abricot: "orange",
  mandarine: "orange",
  carotte: "orange",
  melon: "orange",
  rouille: "orange",
  jaune: "yellow",
  moutarde: "yellow",
  curry: "yellow",
  laiton: "yellow",
  vert: "green",
  kiwi: "green",
  fougère: "green",
  émeraude: "green",
  sauge: "green",
  mousse: "green",
  hellolive: "green",
  bleu: "blue",
  océan: "blue",
  essence: "blue",
  violet: "purple",
  prune: "purple",
  aubergine: "purple",
  orchidée: "purple",
  mauve: "purple",
  lilas: "purple",
  lavande: "purple",
};

const colorFamily = (name: string): typeof ColorFamily.Type => {
  if (/^noir-vert/i.test(name)) return "green";
  const family = FAMILIES[name.toLocaleLowerCase("fr").split(/[\s-]/)[0] ?? ""];
  if (!family) console.warn(`No color family for "${name}", using multicolor`);
  return family ?? "multicolor";
};

const https = (url: string) => (url.startsWith("//") ? `https:${url}` : url);
// Shopify suffixes re-uploads with a UUID: "c865-01__Cotton_Quick_uni_B1_<uuid>.jpg".
const baseName = (url: string) =>
  (url.split("/").pop() ?? "").split("?")[0]?.replace(/_[0-9a-f-]{36}(?=\.\w+$)/, "") ?? "";

const catalog = { id: uuid("catalog"), name: "Gründl", notes: null };
const yarns: Array<typeof CatalogYarn.json.Encoded> = [];
const colorways: Array<typeof CatalogColorway.json.Encoded> = [];
for (const handle of HANDLES) {
  const product = decodeProduct(await fetchText(`${ORIGIN}/${handle}.js`));
  const description = (await fetchText(`${ORIGIN}/${handle}`))
    .match(/<meta name="description" content="([^"]*)"/)?.[1]
    ?.replace(/&#39;/g, "'");
  const length = description?.match(/(\d+) ?m ?\/ ?(\d+) ?g/);
  const needles = description?.match(/aiguilles ([\d,.]+)(?:-([\d,.]+))? ?mm/);
  if (!description || !needles) throw new Error(`No specs for ${handle}: ${description}`);
  const sizes = [needles[1], needles[2] ?? needles[1]].map((size) =>
    Number(size?.replace(",", ".")),
  );
  // ponytail: Gründl gives needle sizes only; the middle of their range stands for the hook.
  const hookSizeMm = Math.round(((sizes[0] ?? 0) + (sizes[1] ?? 0)) * 10) / 20;

  const yarnId = uuid(`yarn:${handle}`);
  yarns.push({
    id: yarnId,
    catalogId: catalog.id,
    name: product.title,
    hookSizeMm,
    weight: weightOf(hookSizeMm),
    weightGrams: length ? Number(length[2]) : null,
    lengthMeters: length ? Number(length[1]) : null,
    composition: composition(description),
    coverPhoto: https(product.featured_image),
    notes: notes(product.description),
  });

  for (const variant of product.variants) {
    const photos = new Map<string, string>();
    for (const url of [variant.featured_image?.src ?? "", ...product.images].map(https)) {
      const name = baseName(url);
      if (name.startsWith(`${variant.sku}__`) && !photos.has(name)) photos.set(name, url);
    }
    const [cover, ...rest] = [...photos].toSorted(([a], [b]) => a.localeCompare(b));
    if (!cover) throw new Error(`No photos for ${handle} ${variant.title}`);
    const number = variant.sku.split("-").pop();
    colorways.push({
      id: uuid(`colorway:${variant.sku}`),
      yarnId,
      // Some color names repeat, their number tells them apart.
      name: `${sentenceCase(variant.title.trim())} (${number})`,
      colorFamily: colorFamily(variant.title.trim()),
      exactColor: null,
      coverPhoto: cover[1],
      photos: rest
        .slice(0, MAX_COLORWAY_PHOTOS)
        .map(([name, url]) => ({ id: uuid(`photo:${name}`), url })),
      notes: null,
    });
  }
  console.log(`${product.title}: ${product.variants.length} colorways`);
}

Schema.decodeSync(Catalog.json)(catalog);
yarns.forEach((yarn) => Schema.decodeSync(CatalogYarn.json)(yarn));
colorways.forEach((colorway) => Schema.decodeSync(CatalogColorway.json)(colorway));

writeFileSync(output, `${JSON.stringify({ catalog, yarns, colorways }, null, 2)}\n`);
console.log(`Wrote ${yarns.length} yarns and ${colorways.length} colorways to ${output}`);
