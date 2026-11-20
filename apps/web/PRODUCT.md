# Product

<!-- impeccable:product-schema 1 -->

Derived from `GLOSSARY.md`, `docs/adr/` and the code, at the user's request. Terms are defined in `GLOSSARY.md`; use them exactly.

## Platform

web

## Users

Hobby crocheters keeping track of their own yarn, Patterns and Projects. Two recurring situations:

- In a yarn store, on a phone, checking what they already own before buying.
- At home while crocheting, hands busy, following a Pattern on a phone, tablet or laptop (all equally likely).

## Product Purpose

Helps crafters keep track of the yarn they own and the yarn they want to buy, so they know in store what they already have; lets them write crochet Patterns and follow them Step by Step in Projects without losing their place.

## Operating Context

- Yarn labels: Brand, Yarn, Colorway, Dye lot, weight, Hook size.
- Brand Catalogs, shared and read-only, from which Yarns and Colorways are Imported.
- Crochet Patterns written in Craft Yarn Council Abbreviations (US terms).
- Crocheting itself: the app is glanced at between stitches, so Focus mode keeps the screen awake.

## Capabilities and Constraints

- Yarn: Directory (Brands, Yarns, Colorways), Stash (Skeins, Remaining, Dye lot), Wishlist (Wishes, Buying a Wish), Catalog Import.
- Patterns: Written Patterns made of Sections and Steps in a strict grammar (ADR 0003), Aliases, Pattern Yarns, Stitch counts always worked out, never typed.
- Projects: one or more Patterns, each with its own Progress and done mark; the user's Colorways chosen for each Pattern Yarn; My notes per Pattern. Progress lives on Projects, never on Patterns (ADR 0002). Focus mode always runs inside a Project.
- Offline mode: the app and what was last opened stay readable offline (service worker); Progress is saved on the device first and synced, the latest change winning.
- Not built yet: PDF Patterns, Upload, Conversion, Resources, Shared Patterns.
- UI in French and English (i18next, English fallback); code and domain terms in English.
- Responsive app shell: sidebar (≥1200px), compact rail (≥721px), bottom bar on mobile.
- Stack: React 19, TanStack Router / Query / Form, Effect, CSS modules with tokens in `src/styles/tokens.css`.

## Brand Commitments

- Name: Woolywonders. A mascot component exists (`src/components/mascot.tsx`).
- Each top-level section has its own hue (yarn, patterns…).

## Evidence on Hand

No testimonials, metrics or marketing content exist; do not fabricate any.

## Product Principles

- The domain language is the interface: one glossary term per concept, never a synonym.
- Never make the crafter retype what the app can work out (Stitch counts, Progress).
- Never lose the crafter's place: Progress survives Pattern edits.
- Usable one-handed and at a glance, in store or mid-row.

## Accessibility & Inclusion

No formal standard recorded (inferred: keep WCAG AA contrast, keyboard focus and large touch targets, as the existing components do).
