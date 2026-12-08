// Scrapes Rico Design yarns and colorways from lesciseauxmagiques.fr, a
// PrestaShop store, into data/catalogs/rico-design.json, as the JSON encoding
// of the catalog models.
//
// Each product is a yarn and each color option a colorway. The shop names
// colors by number only, so the colorway's exact color is the mean of its
// swatch, and its family comes from that. Photos come from the store's
// combination refresh endpoint and are to be stored on import.
//
// Usage: pnpm catalog:scrape:rico-design
/* oxlint-disable no-await-in-loop -- one request at a time, to go easy on the shop */
import type { ColorFamily } from "@woolywonders/core";

import { Catalog, CatalogColorway, CatalogYarn, MAX_COLORWAY_PHOTOS } from "@woolywonders/core";
import { Schema } from "effect";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

import { composition, fetchText, notes, stableUuid, weightOf } from "./catalog-scraping.ts";

const ORIGIN = "https://lesciseauxmagiques.fr";
// Add a product's path, from its URL, to scrape it too.
const PRODUCTS = ["laine-rico-design/rico-design-ricorumi-dk-10778"];
const output = join(import.meta.dirname, "..", "data/catalogs/rico-design.json");

const uuid = (name: string) => stableUuid(`rico-design:${name}`);

// The fields used, out of the page's data-product attribute.
const Product = Schema.Struct({
  id: Schema.Finite,
  name: Schema.String,
  description: Schema.String,
  description_short: Schema.String,
  cover: Schema.Struct({ large: Schema.Struct({ url: Schema.String }) }),
});
const decodeProduct = Schema.decodeSync(Schema.fromJsonString(Product));
const Refresh = Schema.Struct({ product_cover_thumbnails: Schema.String });
const decodeRefresh = Schema.decodeSync(Schema.fromJsonString(Refresh));

const unescape = (text: string) =>
  text
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

const hex = (channels: ReadonlyArray<number>) =>
  `#${channels.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;

// ponytail: HSV cut-offs eyeballed on Ricorumi's swatches; a heathered or
// variegated swatch averages to one color, so it never lands in multicolor.
const colorFamily = ([r = 0, g = 0, b = 0]: ReadonlyArray<number>): typeof ColorFamily.Type => {
  const max = Math.max(r, g, b);
  const range = max - Math.min(r, g, b);
  const v = max / 255;
  const s = max === 0 ? 0 : range / max;
  const hue =
    range === 0
      ? 0
      : max === r
        ? (((g - b) / range) * 60 + 360) % 360
        : max === g
          ? ((b - r) / range) * 60 + 120
          : ((r - g) / range) * 60 + 240;
  if (v < 0.2) return "black";
  if (s < 0.12) return v > 0.85 ? "white" : "gray";
  if (hue >= 10 && hue < 50 && (v < 0.8 || s < 0.25)) return "brown";
  if (hue < 10 || hue >= 345) return s < 0.5 && v > 0.65 ? "pink" : s < 0.45 ? "brown" : "red";
  if (hue < 45) return "orange";
  if (hue < 70) return v < 0.6 ? "green" : "yellow";
  if (hue < 180) return "green";
  if (hue < 255) return "blue";
  if (hue < 300) return "purple";
  return v < 0.4 ? "purple" : "pink";
};

const catalog = { id: uuid("catalog"), name: "Rico Design", notes: null };
const yarns: Array<typeof CatalogYarn.json.Encoded> = [];
const colorways: Array<typeof CatalogColorway.json.Encoded> = [];
for (const path of PRODUCTS) {
  const page = await fetchText(`${ORIGIN}/${path}.html`);
  const product = decodeProduct(unescape(page.match(/data-product="([^"]*)"/)?.[1] ?? ""));
  const description = product.description.replace(/<[^>]+>/g, " ");
  const length = description.match(/(\d+)\s+grammes\s+et\s+(\d+)\s+mètres/);
  const needles = description.match(/aiguilles[^.]*? de ([\d,.]+) à ([\d,.]+) mm/);
  if (!length || !needles) throw new Error(`No specs for ${path}`);
  // ponytail: the shop gives needle sizes only; the middle of the range stands for the hook.
  const hookSizeMm =
    Math.round(
      (Number(needles[1]?.replace(",", ".")) + Number(needles[2]?.replace(",", "."))) * 10,
    ) / 20;

  const yarnId = uuid(`yarn:${product.id}`);
  const name = product.name.replace(/^Rico Design /, "");
  yarns.push({
    id: yarnId,
    catalogId: catalog.id,
    name,
    hookSizeMm,
    weight: weightOf(hookSizeMm),
    weightGrams: Number(length[1]),
    lengthMeters: Number(length[2]),
    composition: composition(description),
    coverPhoto: product.cover.large.url,
    notes: notes(product.description_short),
  });

  const options = page.matchAll(
    /name="group\[(\d+)\]" value="(\d+)"[^>]*>[\s\S]*?url\(([^)]+)\)[\s\S]*?soy_nombre_color">([^<]+)</g,
  );
  for (const [, group, value, swatch, number] of options) {
    const refresh = decodeRefresh(
      await fetchText(
        `${ORIGIN}/index.php?controller=product&id_product=${product.id}&group%5B${group}%5D=${value}&ajax=1&action=refresh`,
        // The store answers a GET with the default color's photos.
        "POST",
      ),
    );
    const [cover, ...rest] = new Set(
      refresh.product_cover_thumbnails.match(/https:[^"\s]*-large_default\/[^"\s]*/g),
    );
    if (!cover) throw new Error(`No photos for ${name} ${number}`);
    const image = await fetch(`${ORIGIN}${swatch}`).then((response) => response.arrayBuffer());
    const { channels } = await sharp(Buffer.from(image)).stats();
    const rgb = channels.slice(0, 3).map((channel) => channel.mean);
    const code = number.trim().padStart(3, "0");
    colorways.push({
      id: uuid(`colorway:${product.id}:${code}`),
      yarnId,
      name: code,
      colorFamily: colorFamily(rgb),
      exactColor: hex(rgb),
      coverPhoto: cover,
      photos: rest.slice(0, MAX_COLORWAY_PHOTOS).map((url) => ({ id: uuid(`photo:${url}`), url })),
      notes: null,
    });
  }
  console.log(`${name}: ${colorways.filter((c) => c.yarnId === yarnId).length} colorways`);
}

Schema.decodeSync(Catalog.json)(catalog);
yarns.forEach((yarn) => Schema.decodeSync(CatalogYarn.json)(yarn));
colorways.forEach((colorway) => Schema.decodeSync(CatalogColorway.json)(colorway));

writeFileSync(output, `${JSON.stringify({ catalog, yarns, colorways }, null, 2)}\n`);
console.log(`Wrote ${yarns.length} yarns and ${colorways.length} colorways to ${output}`);
