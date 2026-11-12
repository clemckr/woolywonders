import type { Colorway, YarnListItem } from "@woolywonders/core";

import { useQuery } from "@tanstack/react-query";
import { Option } from "effect";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "#/components/button.tsx";
import { Icon } from "#/components/icon.tsx";
import { Tag } from "#/components/tag.tsx";
import { YarnWeight } from "#/components/yarn-weight.tsx";
import { colorwaysQueryOptions, useUnitFormat } from "#/features/directory/hooks/use-yarn.ts";
import { groupByColorFamily } from "#/features/directory/lib/colorway-groups.ts";
import { colorFamilyColors, formatComposition } from "#/features/directory/lib/form-values.ts";
import { skeinsQueryOptions } from "#/features/stash/hooks/use-skein.ts";

import styles from "./directory.module.css";

type Item = typeof YarnListItem.Type;
type ColorwayJson = typeof Colorway.json.Type;

const shadeOf = (colorway: Pick<ColorwayJson, "exactColor" | "colorFamily">) =>
  Option.getOrElse(colorway.exactColor, () => colorFamilyColors[colorway.colorFamily]);

export const NotesIcon = ({ size }: { size: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M5 4h10l4 4v12H5z" />
    <path d="M9 12h6M9 16h4" />
  </svg>
);

export const CameraIcon = ({ size }: { size: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
    <circle cx="12" cy="13" r="3.5" />
  </svg>
);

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
        width="28"
        height="28"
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
      <span className={styles.photoLabel}>{t("directory.photo")}</span>
    </span>
  );
};

interface YarnCardProps {
  item: Item;
  /** Opened and scrolled to, e.g. right after an import. */
  focused: boolean;
  onEdit: () => void;
}

export const YarnCard = ({ item, focused, onEdit }: YarnCardProps) => {
  const { t, i18n } = useTranslation();
  const unit = useUnitFormat();
  const { yarn, brandName, colorwayCount, colorChips, skeinCount, matchedColorwayIds } = item;
  const [openChoice, setOpen] = useState<boolean>();
  const open = openChoice ?? (focused || matchedColorwayIds.length > 0);
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    if (focused) ref.current?.scrollIntoView({ block: "start" });
  }, [focused]);

  const composition = Option.match(yarn.composition, {
    onNone: () => "",
    onSome: (fibers) =>
      ` · ${formatComposition(fibers, t("directory.fibers", { returnObjects: true }), i18n.resolvedLanguage)}`,
  });
  const length = Option.map(yarn.lengthMeters, (meters) => unit(meters, "meter"));
  const grams = Option.map(yarn.weightGrams, (value) => unit(value, "gram"));
  const notes = Option.getOrUndefined(yarn.notes);

  return (
    <article ref={ref} className={styles.yarn} aria-label={yarn.name}>
      <div className={styles.yarnHead}>
        <div className={styles.identity}>
          <YarnPhoto item={item} />
          <div style={{ minWidth: 0 }}>
            <h3 className={styles.yarnName}>{yarn.name}</h3>
            <p className={styles.yarnFiber}>
              <span className={styles.yarnBrand}>{brandName}</span>
              {composition}
            </p>
          </div>
        </div>
        <div className={styles.yarnActions}>
          {skeinCount > 0 && (
            <Tag tone="success">{t("directory.inStock", { count: skeinCount })}</Tag>
          )}
          <Button
            size="sm"
            aria-label={t("directory.editLabel", { name: yarn.name })}
            onClick={onEdit}
          >
            {t("directory.edit")}
          </Button>
        </div>
      </div>

      <dl className={styles.specs}>
        <div>
          <dt className={styles.label}>{t("directory.weight")}</dt>
          <dd>
            <YarnWeight weight={yarn.weight} />
          </dd>
        </div>
        <div>
          <dt className={styles.label}>{t("directory.length")}</dt>
          <dd className={styles.num}>
            {Option.isNone(length) && Option.isNone(grams)
              ? "—"
              : [Option.getOrElse(length, () => "—"), Option.getOrElse(grams, () => "—")].join(
                  " / ",
                )}
          </dd>
        </div>
        <div>
          <dt className={styles.label}>{t("directory.hook")}</dt>
          <dd className={styles.num}>{unit(yarn.hookSizeMm, "millimeter")}</dd>
        </div>
        <div>
          <dt className={styles.label}>{t("directory.colorways")}</dt>
          <dd className={styles.num}>{colorwayCount}</dd>
        </div>
      </dl>

      {notes && (
        <p className={open ? styles.notes : `${styles.notes} ${styles.notesClamp}`}>
          <NotesIcon size={18} />
          <span>
            <span className={styles.srOnly}>{t("directory.notesPrefix")}</span>
            {notes}
          </span>
        </p>
      )}

      {open ? (
        <Swatches item={item} onClose={() => setOpen(false)} />
      ) : (
        <div className={styles.paletteLine}>
          <span className={styles.palette} aria-hidden="true">
            {groupByColorFamily(colorChips)
              .flatMap((group) => group.colorways)
              .map((chip, index) => (
                // Chips have no id and may repeat.
                // oxlint-disable-next-line react/no-array-index-key
                <span key={index} style={{ background: shadeOf(chip) }} />
              ))}
          </span>
          <Button
            variant="quiet"
            size="sm"
            iconEnd="chevron-droite"
            aria-expanded={false}
            onClick={() => setOpen(true)}
          >
            {t("directory.showColorways", { count: colorwayCount })}
          </Button>
        </div>
      )}
    </article>
  );
};

const TileSkeleton = () => (
  <span className={`${styles.tile} ${styles.tileSkeleton}`} aria-hidden="true">
    <span className={`${styles.tileSwatch} ${styles.bone}`} />
    <span className={styles.tileBody}>
      <span className={`${styles.bone} ${styles.boneHeading}`} />
      <span className={`${styles.bone} ${styles.boneText}`} />
    </span>
  </span>
);

/** A yarn card's shape while the directory loads. */
export const YarnCardSkeleton = () => (
  <div className={styles.yarn} aria-hidden="true">
    <div className={styles.yarnHead}>
      <div className={styles.identity}>
        <span className={`${styles.photo} ${styles.bone}`} />
        <span className={styles.boneStack}>
          <span className={`${styles.bone} ${styles.boneHeading}`} />
          <span className={`${styles.bone} ${styles.boneText}`} />
        </span>
      </div>
    </div>
    <span className={`${styles.bone} ${styles.boneBand}`} />
    <span className={`${styles.bone} ${styles.boneChips}`} />
  </div>
);

// The open shade card: every colorway by family, light to dark, and the
// sheet of the one picked under its row.
const Swatches = ({ item, onClose }: { item: Item; onClose: () => void }) => {
  const { t } = useTranslation();
  const { data: colorways } = useQuery(colorwaysQueryOptions(item.yarn.id));
  const { data: skeins } = useQuery(skeinsQueryOptions);
  const [selectedId, setSelectedId] = useState<ColorwayJson["id"]>();
  const sorted = groupByColorFamily(colorways?.items ?? []).flatMap((group) => group.colorways);
  const skeinCount = (colorway: ColorwayJson) =>
    skeins?.filter((skein) => skein.colorwayId === colorway.id).length ?? 0;

  return (
    <div className={`${styles.swatches} ${styles.reveal}`}>
      <div className={styles.swatchesHead}>
        <span className={styles.label}>
          {t("directory.swatchCard", { count: item.colorwayCount })}
        </span>
        <Button variant="quiet" size="sm" aria-expanded onClick={onClose}>
          {t("directory.collapse")}
        </Button>
      </div>
      {!selectedId && <p className={styles.hint}>{t("directory.swatchHint")}</p>}
      <div className={styles.swatchGrid} aria-busy={!colorways}>
        {/* As many placeholders as tiles to come, so nothing moves when they arrive. */}
        {!colorways &&
          Array.from({ length: item.colorwayCount }, (_, index) => (
            // oxlint-disable-next-line react/no-array-index-key
            <TileSkeleton key={index} />
          ))}
        {sorted.map((colorway) => {
          const selected = colorway.id === selectedId;
          const stock = skeinCount(colorway);
          const photoCount = (Option.isSome(colorway.coverPhoto) ? 1 : 0) + colorway.photos.length;
          const hit = item.matchedColorwayIds.includes(colorway.id);
          return [
            <button
              key={colorway.id}
              type="button"
              className={hit ? `${styles.tile} ${styles.tileHit}` : styles.tile}
              aria-pressed={selected}
              onClick={() => setSelectedId(selected ? undefined : colorway.id)}
            >
              <span className={styles.tileSwatch} style={{ background: shadeOf(colorway) }}>
                {Option.isSome(colorway.coverPhoto) && (
                  <>
                    <img className={styles.tileImg} src={colorway.coverPhoto.value} alt="" />
                    <span className={styles.tileHex} style={{ background: shadeOf(colorway) }} />
                  </>
                )}
                {stock > 0 && (
                  <span className={styles.tileStock}>
                    <Icon name="check" size={14} />
                    <span className={styles.num}>
                      {t("directory.skeinsShort", { count: stock })}
                    </span>
                  </span>
                )}
              </span>
              <span className={styles.tileBody}>
                <span className={styles.tileName}>{colorway.name}</span>
                <span className={styles.tileMeta}>
                  <span
                    className={styles.dot}
                    style={{ background: colorFamilyColors[colorway.colorFamily] }}
                  />
                  <span>{t(`directory.colorFamilies.${colorway.colorFamily}`)}</span>
                  {photoCount > 0 && (
                    <span className={styles.tileIcon}>
                      <CameraIcon size={14} />
                      <span className={styles.num}>{photoCount}</span>
                      <span className={styles.srOnly}>
                        {" "}
                        {t("directory.photoCount", { count: photoCount })}
                      </span>
                    </span>
                  )}
                  {Option.isSome(colorway.notes) && (
                    <span className={styles.tileIcon}>
                      <NotesIcon size={14} />
                      <span className={styles.srOnly}>{t("directory.withNotes")}</span>
                    </span>
                  )}
                </span>
              </span>
            </button>,
            selected && (
              <ColorwaySheet
                key={`${colorway.id}-sheet`}
                colorway={colorway}
                stock={stock}
                onClose={() => setSelectedId(undefined)}
              />
            ),
          ];
        })}
      </div>
    </div>
  );
};

interface ColorwaySheetProps {
  colorway: ColorwayJson;
  stock: number;
  onClose: () => void;
}

const ColorwaySheet = ({ colorway, stock, onClose }: ColorwaySheetProps) => {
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
          icon="fermer"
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
