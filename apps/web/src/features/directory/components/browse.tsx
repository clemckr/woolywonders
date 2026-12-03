import type { BrandId, YarnListItem } from "@woolywonders/core";
import type { Dispatch, ReactNode, SetStateAction } from "react";

import { ColorFamily, Fiber, YarnWeight } from "@woolywonders/core";
import { Option } from "effect";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "#/components/button.tsx";
import { EmptyState } from "#/components/empty-state.tsx";
import { Icon } from "#/components/icon.tsx";
import { YarnWeight as Weight } from "#/components/yarn-weight.tsx";
import { colorFamilyColors } from "#/features/directory/lib/form-values.ts";

import styles from "./browse.module.css";

type Family = typeof ColorFamily.Type;
type FiberName = typeof Fiber.Type;
type WeightName = typeof YarnWeight.Type;

/** What a listed item can be filtered by. */
export interface Faceted {
  readonly brandId: BrandId | undefined;
  readonly brandName: string;
  readonly weight: WeightName | undefined;
  readonly colorFamilies: ReadonlyArray<Family>;
  readonly fibers: ReadonlyArray<FiberName>;
}

export interface Picked {
  readonly brandId: ReadonlyArray<BrandId>;
  readonly weight: ReadonlyArray<WeightName>;
  readonly colorFamily: ReadonlyArray<Family>;
  readonly fiber: ReadonlyArray<FiberName>;
}

export const noFilters: Picked = { brandId: [], weight: [], colorFamily: [], fiber: [] };

/** A yarn's facets; a colorway narrows the color families to its own. */
export const yarnFacets = (
  item: typeof YarnListItem.Type | undefined,
  colorFamilies: ReadonlyArray<Family> = [
    ...new Set(item?.colorChips.map((chip) => chip.colorFamily)),
  ],
): Faceted => ({
  brandId: item?.yarn.brandId,
  brandName: item?.brandName ?? "",
  weight: item?.yarn.weight,
  colorFamilies,
  fibers: item
    ? Option.match(item.yarn.composition, {
        onNone: () => [],
        onSome: (fibers) => fibers.map(({ fiber }) => fiber),
      })
    : [],
});

const anyOf = <A,>(picked: ReadonlyArray<A>, values: ReadonlyArray<A>) =>
  picked.length === 0 || values.some((value) => picked.includes(value));

/** Any of the picked values within a filter, every filter at once, as the API does. */
export const matches = (picked: Picked, item: Faceted) =>
  anyOf(picked.brandId, item.brandId ? [item.brandId] : []) &&
  anyOf(picked.weight, item.weight ? [item.weight] : []) &&
  anyOf(picked.colorFamily, item.colorFamilies) &&
  anyOf(picked.fiber, item.fibers);

const toggled = <A,>(list: ReadonlyArray<A>, value: A) =>
  list.includes(value) ? list.filter((other) => other !== value) : [...list, value];

const tally = <K,>(keys: Iterable<K>) => {
  const counts = new Map<K, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return counts;
};

export interface Chip {
  readonly key: string;
  readonly label: string;
  readonly remove: () => void;
}

interface CheckProps {
  label: ReactNode;
  count: number | undefined;
  checked: boolean;
  onToggle: () => void;
}

const Check = ({ label, count, checked, onToggle }: CheckProps) => (
  <label className={styles.check}>
    <input type="checkbox" checked={checked} onChange={onToggle} />
    <span className={styles.grow}>{label}</span>
    <span className={`${styles.count} ${styles.num}`}>{count}</span>
  </label>
);

export interface BrowseProps {
  /** The tally beside the page's primary action. */
  summary: ReactNode;
  action: ReactNode;
  className?: string;
  searchLabel: string;
  searchPlaceholder: string;
  query: string;
  onQueryChange: (query: string) => void;
  /** A `<Tabs>` on its own line under the search, or beside it on wide screens. */
  tabs?: ReactNode;
  /** The whole collection, for the filters' options and counts. */
  facets: ReadonlyArray<Faceted>;
  picked: Picked;
  onPickedChange: Dispatch<SetStateAction<Picked>>;
  /** Chips for the page's own filters, after the picked ones. */
  chips?: ReadonlyArray<Chip>;
  onClearAll: () => void;
  resultsLabel: string;
  busy?: boolean;
  /** Above the chips, e.g. an error from the last action. */
  notice?: ReactNode;
  children: ReactNode;
}

/** Search, tabs and filters kept in view above a page's results; the filters sit
    beside them on wide screens and in a panel behind a button otherwise. */
export const Browse = ({
  summary,
  action,
  className,
  searchLabel,
  searchPlaceholder,
  query,
  onQueryChange,
  tabs,
  facets,
  picked,
  onPickedChange: setPicked,
  chips = [],
  onClearAll,
  resultsLabel,
  busy,
  notice,
  children,
}: BrowseProps) => {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [panelOpen, setPanelOpen] = useState(false);

  const collator = new Intl.Collator(i18n.resolvedLanguage, { sensitivity: "base" });
  const brandCounts = tally(facets.flatMap((item) => (item.brandId ? [item.brandId] : [])));
  const brands = [
    ...new Map(
      facets.flatMap((item) => (item.brandId ? [[item.brandId, item.brandName] as const] : [])),
    ).entries(),
  ].toSorted(([, a], [, b]) => collator.compare(a, b));
  const weightCounts = tally(facets.flatMap((item) => (item.weight ? [item.weight] : [])));
  const familyCounts = tally(facets.flatMap((item) => item.colorFamilies));
  const fiberCounts = tally(facets.flatMap((item) => item.fibers));

  // Fiber names are lowercase, to read well inside a composition.
  const fiberName = (fiber: FiberName) => {
    const name = t(`directory.fibers.${fiber}`);
    return name.charAt(0).toLocaleUpperCase(i18n.resolvedLanguage) + name.slice(1);
  };
  const familyName = (family: Family) => t(`directory.colorFamilies.${family}`);

  const allChips: ReadonlyArray<Chip> = [
    ...brands
      .filter(([brandId]) => picked.brandId.includes(brandId))
      .map(([brandId, name]) => ({
        key: brandId,
        label: name,
        remove: () => setPicked((p) => ({ ...p, brandId: toggled(p.brandId, brandId) })),
      })),
    ...YarnWeight.literals
      .filter((weight) => picked.weight.includes(weight))
      .map((weight) => ({
        key: weight,
        label: t("directory.weightTitle", {
          number: YarnWeight.literals.indexOf(weight),
          name: t(`directory.weights.${weight}`),
        }),
        remove: () => setPicked((p) => ({ ...p, weight: toggled(p.weight, weight) })),
      })),
    ...Fiber.literals
      .filter((fiber) => picked.fiber.includes(fiber))
      .map((fiber) => ({
        key: fiber,
        label: fiberName(fiber),
        remove: () => setPicked((p) => ({ ...p, fiber: toggled(p.fiber, fiber) })),
      })),
    ...ColorFamily.literals
      .filter((family) => picked.colorFamily.includes(family))
      .map((family) => ({
        key: family,
        label: t("directory.chipColor", { family: familyName(family) }),
        remove: () => setPicked((p) => ({ ...p, colorFamily: toggled(p.colorFamily, family) })),
      })),
    ...chips,
  ];
  const pickedCount =
    picked.brandId.length + picked.weight.length + picked.colorFamily.length + picked.fiber.length;
  const filtering = query.trim() !== "" || allChips.length > 0;

  return (
    <div className={className ? `${styles.page} ${className}` : styles.page}>
      <div className={styles.head}>
        <p className={styles.sum}>{summary}</p>
        {action}
      </div>

      {/* Sticky: the toolbar, and below 80rem the filter panel opened from it. */}
      <div className={styles.top}>
        <div className={styles.tools}>
          <div className={styles.search}>
            <label className={styles.srOnly} htmlFor={`${id}-search`}>
              {searchLabel}
            </label>
            <span className={styles.searchIcon}>
              <Icon name="search" size={22} />
            </span>
            <input
              id={`${id}-search`}
              className={styles.searchInput}
              type="search"
              autoComplete="off"
              placeholder={searchPlaceholder}
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
            />
            {query && (
              <span className={styles.searchClear}>
                <Button
                  variant="quiet"
                  icon="close"
                  aria-label={t("directory.clearSearch")}
                  onClick={() => onQueryChange("")}
                />
              </span>
            )}
          </div>
          <Button
            className={styles.filterToggle}
            icon="filters"
            aria-expanded={panelOpen}
            aria-controls={`${id}-filters`}
            onClick={() => setPanelOpen(!panelOpen)}
          >
            {pickedCount > 0
              ? t("directory.filtersCount", { count: pickedCount })
              : t("directory.filters")}
          </Button>
          {tabs && <div className={styles.tabsRow}>{tabs}</div>}
        </div>

        <section
          id={`${id}-filters`}
          className={styles.filters}
          aria-label={t("directory.filters")}
          data-open={panelOpen || undefined}
        >
          <div className={styles.filtersHead}>
            <h2>{t("directory.filters")}</h2>
            {filtering && (
              <Button variant="quiet" size="sm" onClick={onClearAll}>
                {t("directory.clearAll")}
              </Button>
            )}
          </div>
          <fieldset className={styles.group}>
            <legend>{t("directory.filterBrand")}</legend>
            {brands.map(([brandId, name]) => (
              <Check
                key={brandId}
                label={name}
                count={brandCounts.get(brandId)}
                checked={picked.brandId.includes(brandId)}
                onToggle={() => setPicked((p) => ({ ...p, brandId: toggled(p.brandId, brandId) }))}
              />
            ))}
          </fieldset>
          <fieldset className={styles.group}>
            <legend>{t("directory.filterWeight")}</legend>
            {YarnWeight.literals
              .filter((weight) => weightCounts.has(weight))
              .map((weight) => (
                <Check
                  key={weight}
                  label={<Weight weight={weight} />}
                  count={weightCounts.get(weight)}
                  checked={picked.weight.includes(weight)}
                  onToggle={() => setPicked((p) => ({ ...p, weight: toggled(p.weight, weight) }))}
                />
              ))}
          </fieldset>
          <fieldset className={styles.group}>
            <legend>{t("directory.filterColor")}</legend>
            {ColorFamily.literals
              .filter((family) => familyCounts.has(family))
              .map((family) => (
                <Check
                  key={family}
                  label={
                    <>
                      <span
                        className={styles.dot}
                        style={{ background: colorFamilyColors[family] }}
                      />
                      {familyName(family)}
                    </>
                  }
                  count={familyCounts.get(family)}
                  checked={picked.colorFamily.includes(family)}
                  onToggle={() =>
                    setPicked((p) => ({ ...p, colorFamily: toggled(p.colorFamily, family) }))
                  }
                />
              ))}
          </fieldset>
          <fieldset className={styles.group}>
            <legend>{t("directory.filterFiber")}</legend>
            {Fiber.literals
              .filter((fiber) => fiberCounts.has(fiber))
              .map((fiber) => (
                <Check
                  key={fiber}
                  label={fiberName(fiber)}
                  count={fiberCounts.get(fiber)}
                  checked={picked.fiber.includes(fiber)}
                  onToggle={() => setPicked((p) => ({ ...p, fiber: toggled(p.fiber, fiber) }))}
                />
              ))}
          </fieldset>
        </section>
      </div>

      <section className={styles.results} aria-label={resultsLabel} aria-busy={busy}>
        {(notice || allChips.length > 0) && (
          <div className={styles.summaryBlock}>
            {notice}
            {allChips.length > 0 && (
              <div className={styles.chips}>
                {allChips.map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    className={styles.chip}
                    aria-label={t("directory.removeFilter", { label: chip.label })}
                    onClick={chip.remove}
                  >
                    {chip.label}
                    <Icon name="close" size={16} />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {children}
      </section>
    </div>
  );
};

/** Shown when the search and filters leave nothing, with a way back to everything. */
export const NoMatch = ({ title, onClear }: { title: string; onClear: () => void }) => {
  const { t } = useTranslation();
  return (
    <EmptyState
      className={styles.none}
      title={title}
      mood="thinking"
      size={104}
      mascotLabel={t("directory.noMatch.mascot")}
      action={<Button onClick={onClear}>{t("directory.noMatch.clear")}</Button>}
    >
      {t("directory.noMatch.text")}
    </EmptyState>
  );
};
