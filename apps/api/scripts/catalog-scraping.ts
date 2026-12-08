// Shared by the catalog scrapers.
/* oxlint-disable no-await-in-loop -- retries wait on each other */
import type { Fiber, YarnWeight } from "@woolywonders/core";

import { Notes } from "@woolywonders/core";
import { Schema } from "effect";
import { createHash } from "node:crypto";

const USER_AGENT = "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/130 Safari/537.36";

export const fetchText = async (url: string, method = "GET"): Promise<string> => {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, { method, headers: { "user-agent": USER_AGENT } });
    if (response.ok) return response.text();
    if (attempt === 3) throw new Error(`${response.status} ${url}`);
    await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
  }
};

// Stable UUIDs (v5 layout), so scraping again keeps the ids imports link to.
export const stableUuid = (name: string) => {
  const h = createHash("sha1").update(name).digest("hex");
  const variant = ((parseInt(h.charAt(16), 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

export const sentenceCase = (text: string) =>
  text.charAt(0).toLocaleUpperCase("fr") + text.slice(1).toLocaleLowerCase("fr");

const isNotes = Schema.is(Notes);
export const notes = (html: string | null) => {
  const text = (html ?? "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text && isNotes(text) ? text : null;
};

// The Craft Yarn Council's recommended metric hook ranges. They share their
// bounds, which go to the heavier weight.
export const weightOf = (hookSizeMm: number): typeof YarnWeight.Type =>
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

const FIBERS: Record<string, typeof Fiber.Type> = {
  coton: "cotton",
  laine: "wool",
  mérinos: "merino",
  mohair: "mohair",
  alpaga: "alpaca",
  cachemire: "cashmere",
  soie: "silk",
  lin: "linen",
  bambou: "bamboo",
  viscose: "viscose",
  acrylique: "acrylic",
  polyamide: "nylon",
  polyester: "polyester",
};

// "100 % coton (mercerisé, gazé, peigné)", "70 % laine, 30 % polyamide".
export const composition = (text: string) => {
  const byFiber = new Map<typeof Fiber.Type, number>();
  for (const [, percentage, name] of text.matchAll(/(\d+) ?% ([\p{L}]+)/gu)) {
    const fiber = FIBERS[name?.toLocaleLowerCase("fr") ?? ""] ?? "other";
    byFiber.set(fiber, (byFiber.get(fiber) ?? 0) + Number(percentage));
  }
  const [first, ...rest] = [...byFiber].map(([fiber, percentage]) => ({ fiber, percentage }));
  const total = [first, ...rest].reduce((sum, fiber) => sum + (fiber?.percentage ?? 0), 0);
  return first && total === 100 ? ([first, ...rest] as const) : null;
};
