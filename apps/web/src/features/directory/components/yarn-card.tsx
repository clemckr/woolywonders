import type { Colorway, YarnListItem } from "@woolywonders/core";

import { useQuery } from "@tanstack/react-query";
import { Option } from "effect";
import { Fragment, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "#/components/button.tsx";
import { Icon } from "#/components/icon.tsx";
import { Tag } from "#/components/tag.tsx";
import { YarnWeight } from "#/components/yarn-weight.tsx";
import { colorwaysQueryOptions, useUnitFormat } from "#/features/directory/hooks/use-yarn.ts";
import { groupByColorFamily } from "#/features/directory/lib/colorway-groups.ts";
import { colorFamilyColors, formatComposition } from "#/features/directory/lib/form-values.ts";
import { skeinsQueryOptions } from "#/features/stash/hooks/use-skein.ts";

import type { Outcome } from "./yarn-form.tsx";

import { ColorwayEditor } from "./colorway-editor.tsx";
import styles from "./directory.module.css";

type Item = typeof YarnListItem.Type;
type ColorwayJson = typeof Colorway.json.Type;

const shadeOf = (colorway: Pick<ColorwayJson, "exactColor" | "colorFamily">) =>
  Option.getOrElse(colorway.exactColor, () => colorFamilyColors[colorway.colorFamily]);

export const YarnPhoto = ({ item }: { item: Item }) => {
  const { t } = useTranslation();
  const { yarn, colorChips } = item;
  if (Option.isSome(yarn.coverPhoto))
    return (
      <img
        className={styles.photo}
        src={yarn.coverPhoto.value}
        alt={t("directory.photoOf", { name: yarn.name })}
      />
    );
  // Tinted with the first colorway, soft enough for the label to stay legible.
  const tint = colorChips[0] ? shadeOf(colorChips[0]) : "var(--surface-sunken)";
  return (
    <span
      className={`${styles.photo} ${styles.photoEmpty}`}
      aria-hidden="true"
      style={{ background: `color-mix(in srgb, ${tint} 35%, var(--surface-raised))` }}
    >
      <svg
        width="24"
        height="24"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="8" />
        <path d="M6 8.5c4 0 8 2.5 10.5 7" />
        <path d="M4.5 12.5c4.5-.5 9 1.5 11 6" />
        <path d="M9 4.5c3 1.5 6.5 5 8 10" />
        <path d="M19 19l2.5 1" />
      </svg>
    </span>
  );
};

interface YarnCardProps {
  item: Item;
  /** Scrolled to, e.g. right after an import. */
  focused: boolean;
  onEdit: () => void;
  /** A colorway saved or deleted from its swatch. */
  onOutcome: (outcome?: Outcome) => void;
}

// One line of who the yarn is, then every colorway as a swatch.
export const YarnCard = ({ item, focused, onEdit, onOutcome }: YarnCardProps) => {
  const { t, i18n } = useTranslation();
  const unit = useUnitFormat();
  const { yarn, brandName, skeinCount } = item;
  const ref = useRef<HTMLElement>(null);
  const swatchesId = useId();
  // A search that matches colorways shows them, even on a collapsed card.
  const hits = item.matchedColorwayIds.join();
  // Closed by default; `toggled` keeps the first render from animating.
  const [expanded, setExpanded] = useState(hits !== "");
  const [toggled, setToggled] = useState(false);
  const [seenHits, setSeenHits] = useState(hits);
  if (hits !== seenHits) {
    setSeenHits(hits);
    if (hits) setExpanded(true);
  }

  useEffect(() => {
    if (focused) ref.current?.scrollIntoView({ block: "start" });
  }, [focused]);

  const composition = Option.match(yarn.composition, {
    onNone: () => "",
    onSome: (fibers) =>
      ` · ${formatComposition(fibers, t("directory.fibers", { returnObjects: true }), i18n.resolvedLanguage)}`,
  });
  const skein = [
    ...Option.toArray(Option.map(yarn.lengthMeters, (meters) => unit(meters, "meter"))),
    ...Option.toArray(Option.map(yarn.weightGrams, (value) => unit(value, "gram"))),
  ].join(" / ");

  return (
    <article ref={ref} className={styles.yarn} aria-label={yarn.name}>
      <div className={styles.yarnHead}>
        <YarnPhoto item={item} />
        <div className={styles.yarnTitle}>
          <h3 className={styles.yarnName}>{yarn.name}</h3>
          <p className={styles.yarnFiber}>
            <span className={styles.yarnBrand}>{brandName}</span>
            {composition}
          </p>
        </div>
        <dl className={styles.specs}>
          <div>
            <dt className={styles.srOnly}>{t("directory.weight")}</dt>
            <dd>
              <YarnWeight weight={yarn.weight} />
            </dd>
          </div>
          {skein && (
            <div>
              <dt className={styles.srOnly}>{t("directory.length")}</dt>
              <dd className={styles.num}>{skein}</dd>
            </div>
          )}
          <div>
            <dt className={styles.srOnly}>{t("directory.hook")}</dt>
            <dd className={styles.num}>
              {t("directory.hookShort", { size: unit(yarn.hookSizeMm, "millimeter") })}
            </dd>
          </div>
        </dl>
        <div className={styles.yarnActions}>
          {skeinCount > 0 && (
            <Tag tone="success">{t("directory.inStock", { count: skeinCount })}</Tag>
          )}
          <Button
            size="sm"
            icon="manual"
            aria-label={t("directory.editLabel", { name: yarn.name })}
            onClick={onEdit}
          >
            {t("directory.editYarn")}
          </Button>
        </div>
      </div>

      <button
        type="button"
        className={styles.colorwaysToggle}
        aria-expanded={expanded}
        aria-controls={swatchesId}
        onClick={() => {
          setExpanded(!expanded);
          setToggled(true);
        }}
      >
        <Icon name="chevron-down" size={20} />
        <span className={styles.num}>
          {t("directory.colorwayCount", { count: item.colorwayCount })}
        </span>
        {!expanded && <ShadeStrip item={item} />}
      </button>

      <Swatches
        id={swatchesId}
        hidden={!expanded}
        reveal={toggled}
        item={item}
        onOutcome={onOutcome}
      />
    </article>
  );
};

// Every shade side by side, light to dark per family: the collapsed card's colorways.
const ShadeStrip = ({ item }: { item: Item }) => (
  <span className={styles.shadeStrip} aria-hidden="true">
    {groupByColorFamily(item.colorChips)
      .flatMap((group) => group.colorways)
      .map((chip, index) => (
        // oxlint-disable-next-line react/no-array-index-key
        <span key={index} style={{ background: shadeOf(chip) }} />
      ))}
  </span>
);

const TileSkeleton = () => (
  <span className={`${styles.tile} ${styles.tileSkeleton}`} aria-hidden="true">
    <span className={`${styles.tileSwatch} ${styles.bone}`} />
    <span className={`${styles.bone} ${styles.boneText}`} />
  </span>
);

/** A yarn card's shape while the directory loads. */
export const YarnCardSkeleton = () => (
  <div className={styles.yarn} aria-hidden="true">
    <div className={styles.yarnHead}>
      <span className={`${styles.photo} ${styles.bone}`} />
      <span className={`${styles.yarnTitle} ${styles.boneStack}`}>
        <span className={`${styles.bone} ${styles.boneHeading}`} />
        <span className={`${styles.bone} ${styles.boneText}`} />
      </span>
    </div>
    <div className={styles.swatchGrid}>
      {["a", "b", "c", "d", "e"].map((tile) => (
        <TileSkeleton key={tile} />
      ))}
    </div>
  </div>
);

type Open = { readonly id: ColorwayJson["id"]; readonly editing: boolean } | "new";

// Every colorway by family, light to dark, then one to add. The one picked
// opens under its row: its sheet, or its form once "Edit" is pressed.
interface SwatchesProps {
  id: string;
  hidden: boolean;
  /** Fades in when shown again. */
  reveal: boolean;
  item: Item;
  onOutcome: (outcome?: Outcome) => void;
}

// Stays mounted while hidden, so an open sheet or form survives a collapse.
const Swatches = ({ id, hidden, reveal, item, onOutcome }: SwatchesProps) => {
  const { t } = useTranslation();
  const { data: colorways } = useQuery(colorwaysQueryOptions(item.yarn.id));
  const { data: skeins } = useQuery(skeinsQueryOptions);
  const [open, setOpen] = useState<Open>();
  const sorted = groupByColorFamily(colorways?.items ?? []).flatMap((group) => group.colorways);
  const skeinCount = (colorway: ColorwayJson) =>
    skeins?.filter((skein) => skein.colorwayId === colorway.id).length ?? 0;
  const close = (outcome?: Outcome) => {
    setOpen(undefined);
    if (outcome) onOutcome(outcome);
  };

  return (
    <fieldset
      id={id}
      hidden={hidden}
      className={reveal ? `${styles.swatchGrid} ${styles.reveal}` : styles.swatchGrid}
      aria-busy={!colorways}
    >
      <legend className={styles.srOnly}>
        {t("directory.colorwaysOf", { name: item.yarn.name, count: item.colorwayCount })}
      </legend>
      {/* As many placeholders as tiles to come, so nothing moves when they arrive. */}
      {!colorways &&
        Array.from({ length: item.colorwayCount }, (_, index) => (
          // oxlint-disable-next-line react/no-array-index-key
          <TileSkeleton key={index} />
        ))}
      {sorted.map((colorway) => {
        const selected = open !== "new" && open?.id === colorway.id;
        const stock = skeinCount(colorway);
        const hit = item.matchedColorwayIds.includes(colorway.id);
        // Keyed by colorway, so an open editor stays mounted when a save re-sorts the tiles.
        return (
          <Fragment key={colorway.id}>
            <button
              type="button"
              className={hit ? `${styles.tile} ${styles.tileHit}` : styles.tile}
              aria-pressed={selected}
              aria-label={
                stock > 0
                  ? t("directory.tileLabelStock", { name: colorway.name, count: stock })
                  : colorway.name
              }
              onClick={() => setOpen(selected ? undefined : { id: colorway.id, editing: false })}
            >
              <span className={styles.tileSwatch} style={{ background: shadeOf(colorway) }}>
                {Option.isSome(colorway.coverPhoto) && (
                  <img className={styles.tileImg} src={colorway.coverPhoto.value} alt="" />
                )}
                {stock > 0 && (
                  <span className={`${styles.tileStock} ${styles.num}`} aria-hidden="true">
                    <Icon name="check" size={12} />
                    {stock}
                  </span>
                )}
              </span>
              <span className={styles.tileName}>{colorway.name}</span>
            </button>
            {selected &&
              (open.editing ? (
                <ColorwayEditor
                  key={`${colorway.id}-edit`}
                  item={item}
                  colorwayId={colorway.id}
                  stock={stock}
                  onClose={close}
                />
              ) : (
                <ColorwaySheet
                  key={`${colorway.id}-sheet`}
                  colorway={colorway}
                  stock={stock}
                  onEdit={() => setOpen({ id: colorway.id, editing: true })}
                  onClose={() => setOpen(undefined)}
                />
              ))}
          </Fragment>
        );
      })}
      {colorways && (
        <button
          type="button"
          className={`${styles.tile} ${styles.tileAdd}`}
          aria-pressed={open === "new"}
          aria-label={t("directory.editor.addColorway")}
          onClick={() => setOpen(open === "new" ? undefined : "new")}
        >
          <span className={styles.tileSwatch}>
            <Icon name="plus" size={22} />
          </span>
          <span className={styles.tileName}>{t("directory.addColorwayShort")}</span>
        </button>
      )}
      {open === "new" && <ColorwayEditor item={item} onClose={close} />}
    </fieldset>
  );
};

interface ColorwaySheetProps {
  colorway: ColorwayJson;
  stock: number;
  onEdit: () => void;
  onClose: () => void;
}

const ColorwaySheet = ({ colorway, stock, onEdit, onClose }: ColorwaySheetProps) => {
  const { t } = useTranslation();
  const shots = [...Option.toArray(colorway.coverPhoto), ...colorway.photos.map((p) => p.url)];
  // 0 is the exact color, 1… the photos; the cover first when there is one.
  const [view, setView] = useState(shots.length > 0 ? 1 : 0);
  const exact = Option.map(colorway.exactColor, (hex) => hex.toUpperCase());
  const family = t(`directory.colorFamilies.${colorway.colorFamily}`);
  const views = [
    t("directory.detail.exactColor"),
    ...shots.map((_, index) =>
      index === 0 && Option.isSome(colorway.coverPhoto)
        ? t("directory.detail.mainPhoto")
        : t("directory.detail.photo", { number: index + 1 }),
    ),
  ];
  const shown = shots[view - 1];

  return (
    <section
      className={`${styles.detail} ${styles.reveal}`}
      aria-label={t("directory.detail.region", { name: colorway.name })}
    >
      <span className={styles.detailClose}>
        <Button
          variant="quiet"
          size="sm"
          icon="close"
          aria-label={t("directory.detail.close", { name: colorway.name })}
          onClick={onClose}
        />
      </span>
      <div className={styles.detailMedia}>
        <div className={styles.detailMain} style={{ background: shadeOf(colorway) }}>
          {shown ? (
            <img
              className={styles.detailImg}
              src={shown}
              alt={t("directory.detail.viewAlt", { view: views[view], name: colorway.name })}
            />
          ) : (
            <span className={styles.detailPill}>
              {Option.match(exact, {
                onNone: () => t("directory.detail.pillFamily", { family }),
                onSome: (hex) =>
                  shots.length > 0
                    ? t("directory.detail.pillExact", { hex })
                    : t("directory.detail.pillNoPhoto"),
              })}
            </span>
          )}
        </div>
        {shots.length > 0 && (
          <fieldset className={styles.thumbs}>
            <legend className={styles.srOnly}>{t("directory.detail.views")}</legend>
            {views.map((label, index) => (
              <button
                key={label}
                type="button"
                className={styles.thumb}
                aria-pressed={index === view}
                aria-label={label}
                onClick={() => setView(index)}
              >
                {index === 0 ? (
                  <span style={{ background: shadeOf(colorway) }} />
                ) : (
                  <img src={shots[index - 1]} alt="" />
                )}
              </button>
            ))}
          </fieldset>
        )}
      </div>
      <div className={styles.detailInfo}>
        <div className={styles.detailHead}>
          <h4 className={styles.detailName}>{colorway.name}</h4>
          <span className={styles.detailFamily}>
            <span
              className={styles.dot}
              style={{ background: colorFamilyColors[colorway.colorFamily] }}
            />
            {family}
          </span>
        </div>
        <div>
          <Button size="sm" icon="manual" onClick={onEdit}>
            {t("directory.colorwayEditor.edit")}
          </Button>
        </div>
        <dl className={styles.detailSpecs}>
          <div>
            <dt className={styles.label}>{t("directory.detail.exactColorLabel")}</dt>
            <dd>
              {Option.isSome(exact) ? (
                <>
                  <span className={styles.detailHexSwatch} style={{ background: exact.value }} />
                  <span className={styles.num}>{exact.value}</span>
                </>
              ) : (
                t("directory.detail.noExactColor")
              )}
            </dd>
          </div>
          <div>
            <dt className={styles.label}>{t("directory.detail.stock")}</dt>
            <dd>
              {stock > 0 ? t("stash.skeins", { count: stock }) : t("directory.detail.notInStock")}
            </dd>
          </div>
          <div>
            <dt className={styles.label}>{t("directory.detail.photos")}</dt>
            <dd className={styles.num}>
              {shots.length > 0
                ? t("directory.detail.photosOf", { count: shots.length })
                : t("directory.detail.noPhotos")}
            </dd>
          </div>
        </dl>
        {Option.isSome(colorway.notes) && (
          <div className={styles.detailNotes}>
            <span className={styles.label}>{t("directory.detail.notes")}</span>
            <p>{colorway.notes.value}</p>
          </div>
        )}
      </div>
    </section>
  );
};
