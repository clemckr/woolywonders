import type { BrandId, ColorFamily, Fiber, YarnId } from "@woolywonders/core";
import type { ReactElement, ReactNode } from "react";

import { Menu } from "@base-ui/react/menu";
import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { ColorFamily as Families, Fiber as Fibers, YarnWeight } from "@woolywonders/core";
import { Option } from "effect";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import type { YarnFilters } from "#/features/directory/hooks/use-yarn.ts";

import { Button } from "#/components/button.tsx";
import { EmptyState } from "#/components/empty-state.tsx";
import { Icon } from "#/components/icon.tsx";
import { Tabs } from "#/components/tabs.tsx";
import { toast } from "#/components/toast.tsx";
import { YarnWeight as Weight } from "#/components/yarn-weight.tsx";
import {
  filteredYarnsQueryOptions,
  yarnCountQueryOptions,
  yarnsQueryOptions,
} from "#/features/directory/hooks/use-yarn.ts";
import { colorFamilyColors } from "#/features/directory/lib/form-values.ts";

import type { Outcome } from "./yarn-form.tsx";

import styles from "./directory.module.css";
import { YarnCard, YarnCardSkeleton } from "./yarn-card.tsx";
import { YarnEditor } from "./yarn-form.tsx";

type Stock = "all" | "owned" | "none";

interface Picked {
  readonly brandId: ReadonlyArray<BrandId>;
  readonly weight: ReadonlyArray<typeof YarnWeight.Type>;
  readonly colorFamily: ReadonlyArray<typeof ColorFamily.Type>;
  readonly fiber: ReadonlyArray<typeof Fiber.Type>;
}

const noFilters: Picked = { brandId: [], weight: [], colorFamily: [], fiber: [] };

const toggled = <A,>(list: ReadonlyArray<A>, value: A) =>
  list.includes(value) ? list.filter((other) => other !== value) : [...list, value];

const tally = <K,>(keys: Iterable<K>) => {
  const counts = new Map<K, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return counts;
};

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

/** Yarn › Directory: search, filters and the directory's yarns, each editable in place. */
export const DirectoryPage = ({
  focusedYarnId,
  importLink,
}: {
  focusedYarnId?: YarnId | undefined;
  /** The catalog import's `<Link>`, from the route so the page needs no router to render. */
  importLink?: ReactElement;
}) => {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [query, setQuery] = useState("");
  const [stock, setStock] = useState<Stock>("all");
  const [picked, setPicked] = useState(noFilters);
  const [panelOpen, setPanelOpen] = useState(false);
  const [editing, setEditing] = useState<YarnId | "new">();
  // A save or deletion shows as a toast; an error stays inline until the next action.
  const [outcome, setOutcome] = useState<Outcome>();

  const q = query.trim();
  const filters: YarnFilters = {
    ...(q && { q }),
    ...(picked.brandId.length > 0 && { brandId: picked.brandId }),
    ...(picked.weight.length > 0 && { weight: picked.weight }),
    ...(picked.colorFamily.length > 0 && { colorFamily: picked.colorFamily }),
    ...(picked.fiber.length > 0 && { fiber: picked.fiber }),
    ...(stock !== "all" && { stock }),
  };
  const filtering = Object.keys(filters).length > 0;

  // Counts beside each filter, over the whole directory.
  const {
    data: { items: everything, total: everyCount },
  } = useSuspenseQuery(yarnsQueryOptions);
  // ponytail: a request per keystroke, cancelled by the next; debounce if the API minds.
  const results = useInfiniteQuery({
    ...filteredYarnsQueryOptions(filters),
    placeholderData: keepPreviousData,
  });
  const items = results.data?.pages.flatMap((page) => page.items) ?? [];

  const collator = new Intl.Collator(i18n.resolvedLanguage, { sensitivity: "base" });
  const brandCounts = tally(everything.map((item) => item.yarn.brandId));
  const brands = [
    ...new Map(everything.map((item) => [item.yarn.brandId, item.brandName])).entries(),
  ].toSorted(([, a], [, b]) => collator.compare(a, b));
  const weightCounts = tally(everything.map((item) => item.yarn.weight));
  const familyCounts = tally(
    everything.flatMap((item) => [...new Set(item.colorChips.map((chip) => chip.colorFamily))]),
  );
  const fiberCounts = tally(
    everything.flatMap((item) =>
      Option.match(item.yarn.composition, {
        onNone: () => [],
        onSome: (fibers) => fibers.map(({ fiber }) => fiber),
      }),
    ),
  );
  const owned = everything.filter((item) => item.skeinCount > 0).length;
  // The stock tabs count what the search and the other filters leave.
  const { stock: _stock, ...scope } = filters;
  const scoped = Object.keys(scope).length > 0;
  const scopedAll = useQuery({
    ...yarnCountQueryOptions(scope),
    enabled: scoped,
    placeholderData: keepPreviousData,
  });
  const scopedOwned = useQuery({
    ...yarnCountQueryOptions({ ...scope, stock: "owned" }),
    enabled: scoped,
    placeholderData: keepPreviousData,
  });
  // Until the first scoped counts arrive, the whole directory's.
  const tabAll = scoped ? (scopedAll.data ?? everyCount) : everyCount;
  const tabOwned = scoped ? (scopedOwned.data ?? owned) : owned;
  // Fiber names are lowercase, to read well inside a composition.
  const fiberName = (fiber: typeof Fiber.Type) => {
    const name = t(`directory.fibers.${fiber}`);
    return name.charAt(0).toLocaleUpperCase(i18n.resolvedLanguage) + name.slice(1);
  };
  const familyName = (family: typeof ColorFamily.Type) => t(`directory.colorFamilies.${family}`);

  const chips = [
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
    ...Fibers.literals
      .filter((fiber) => picked.fiber.includes(fiber))
      .map((fiber) => ({
        key: fiber,
        label: fiberName(fiber),
        remove: () => setPicked((p) => ({ ...p, fiber: toggled(p.fiber, fiber) })),
      })),
    ...Families.literals
      .filter((family) => picked.colorFamily.includes(family))
      .map((family) => ({
        key: family,
        label: t("directory.chipColor", { family: familyName(family) }),
        remove: () => setPicked((p) => ({ ...p, colorFamily: toggled(p.colorFamily, family) })),
      })),
    ...(stock === "all"
      ? []
      : [{ key: "stock", label: t(`directory.stock.${stock}`), remove: () => setStock("all") }]),
  ];
  const pickedCount =
    picked.brandId.length + picked.weight.length + picked.colorFamily.length + picked.fiber.length;

  const clearAll = () => {
    setQuery("");
    setStock("all");
    setPicked(noFilters);
  };
  const edit = (target: YarnId | "new") => {
    setOutcome(undefined);
    setEditing(target);
  };
  const close = (result?: Outcome) => {
    setEditing(undefined);
    if (result?.error) setOutcome(result);
    else if (result) toast(result.message, { tone: "success" });
  };
  const onlyBrand =
    picked.brandId.length === 1
      ? brands.find(([brandId]) => brandId === picked.brandId[0])
      : undefined;

  // Import fills in a brand's yarns and colorways, so it comes first; typing a label in is the fallback.
  const addMenu = (
    <Menu.Root>
      <Menu.Trigger
        render={<Button variant="primary" icon="plus" iconEnd="chevron-down" />}
        nativeButton
      >
        {t("directory.add")}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className={styles.addPositioner} side="bottom" align="end" sideOffset={8}>
          <Menu.Popup className={styles.addPopup}>
            {importLink && (
              <Menu.LinkItem className={styles.addItem} render={importLink}>
                <Icon name="catalog" size={22} />
                <span className={styles.addLabel}>{t("directory.addMenu.catalog")}</span>
                <span className={styles.addHint}>{t("directory.addMenu.catalogHint")}</span>
              </Menu.LinkItem>
            )}
            <Menu.Item className={styles.addItem} onClick={() => edit("new")}>
              <Icon name="manual" size={22} />
              <span className={styles.addLabel}>{t("directory.addMenu.manual")}</span>
              <span className={styles.addHint}>{t("directory.addMenu.manualHint")}</span>
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );

  if (everyCount === 0 && editing !== "new")
    return (
      <EmptyState
        className={styles.none}
        title={t("directory.empty")}
        mascotLabel={t("directory.emptyMascot")}
        action={
          <div className={styles.emptyActions}>
            {importLink && (
              <Button variant="primary" icon="catalog" render={importLink} nativeButton={false}>
                {t("catalog.importButton")}
              </Button>
            )}
            <Button icon="manual" onClick={() => edit("new")}>
              {t("directory.addMenu.manualLong")}
            </Button>
          </div>
        }
      >
        {t("directory.emptyText")}
      </EmptyState>
    );

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <p className={styles.sum}>
          <b className={styles.num}>{everyCount}</b>{" "}
          {t("directory.yarnCount", { count: everyCount }).replace(/^\d+\s*/, "")}
          {" · "}
          <b className={styles.num}>{brands.length}</b>{" "}
          {t("directory.brands", { count: brands.length }).replace(/^\d+\s*/, "")}
        </p>
        {addMenu}
      </div>

      <div className={styles.tools}>
        <div className={styles.search}>
          <label className={styles.srOnly} htmlFor={`${id}-search`}>
            {t("directory.searchLabel")}
          </label>
          <span className={styles.searchIcon}>
            <Icon name="search" size={22} />
          </span>
          <input
            id={`${id}-search`}
            className={styles.searchInput}
            type="search"
            autoComplete="off"
            placeholder={t("directory.searchPlaceholder")}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setOutcome(undefined);
            }}
          />
          {query && (
            <span className={styles.searchClear}>
              <Button
                variant="quiet"
                icon="close"
                aria-label={t("directory.clearSearch")}
                onClick={() => setQuery("")}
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
        <div className={styles.stockRow}>
          <Tabs
            className={styles.stockTabs}
            label={t("directory.stockLabel")}
            items={[
              { id: "all", label: t("directory.stock.all"), count: tabAll },
              { id: "owned", label: t("directory.stock.owned"), count: tabOwned },
              { id: "none", label: t("directory.stock.none"), count: tabAll - tabOwned },
            ]}
            value={stock}
            onValueChange={(value) =>
              setStock(value === "owned" || value === "none" ? value : "all")
            }
          />
        </div>
      </div>

      <div className={styles.body}>
        <section
          id={`${id}-filters`}
          className={styles.filters}
          aria-label={t("directory.filters")}
          data-open={panelOpen || undefined}
        >
          <div className={styles.filtersHead}>
            <h2>{t("directory.filters")}</h2>
            {filtering && (
              <Button variant="quiet" size="sm" onClick={clearAll}>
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
            {Families.literals
              .filter((family) => familyCounts.has(family))
              .map((family) => (
                <Check
                  key={family}
                  label={
                    <>
                      <span
                        className={styles.dot}
                        style={{ background: colorFamilyColors[family], marginRight: 12 }}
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
            {Fibers.literals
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

        <section
          className={styles.results}
          aria-label={t("directory.results")}
          aria-busy={results.isPlaceholderData}
        >
          {/* Always mounted, so screen readers announce errors. */}
          <output className={styles.srOnly}>{outcome?.message}</output>
          {(outcome?.error || chips.length > 0) && (
            <div className={styles.summaryBlock}>
              {outcome?.error && (
                <p className={styles.alert} aria-hidden="true">
                  <Icon name="error" size={20} />
                  {outcome.message}
                </p>
              )}
              {chips.length > 0 && (
                <div className={styles.chips}>
                  {chips.map((chip) => (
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

          <div className={styles.list}>
            {editing === "new" && <YarnEditor brandName={onlyBrand?.[1]} onClose={close} />}
            {items.map((item) =>
              editing === item.yarn.id ? (
                <YarnEditor key={item.yarn.id} item={item} onClose={close} />
              ) : (
                <YarnCard
                  key={item.yarn.id}
                  item={item}
                  focused={item.yarn.id === focusedYarnId}
                  onEdit={() => edit(item.yarn.id)}
                  onOutcome={setOutcome}
                />
              ),
            )}
            {results.isFetchNextPageError && (
              <p className={styles.alert} role="alert">
                <Icon name="error" size={20} />
                {t("directory.moreError")}
              </p>
            )}
            {results.hasNextPage && (
              <Button
                className={styles.more}
                disabled={results.isFetchingNextPage}
                onClick={() => void results.fetchNextPage()}
              >
                {t("directory.more")}
              </Button>
            )}
          </div>

          {/* A failed search; failed refetches keep showing the yarns they had. */}
          {results.isError && !results.data && <LoadError onRetry={() => void results.refetch()} />}

          {items.length === 0 && results.isSuccess && !results.isPlaceholderData && (
            <EmptyState
              className={styles.none}
              title={t("directory.noMatch.title")}
              mood="thinking"
              size={104}
              mascotLabel={t("directory.noMatch.mascot")}
              action={<Button onClick={clearAll}>{t("directory.noMatch.clear")}</Button>}
            >
              {t("directory.noMatch.text")}
            </EmptyState>
          )}
        </section>
      </div>
    </div>
  );
};

const LoadError = ({ onRetry }: { onRetry: () => void }) => {
  const { t } = useTranslation();
  return (
    <div role="alert">
      <EmptyState
        className={styles.none}
        title={t("directory.loadError.title")}
        mood="oops"
        size={104}
        mascotLabel={t("directory.loadError.mascot")}
        action={<Button onClick={onRetry}>{t("directory.loadError.retry")}</Button>}
      >
        {t("directory.loadError.text")}
      </EmptyState>
    </div>
  );
};

/** Shown by the route when the directory fails to load; retrying re-runs its loader. */
export const DirectoryPageError = () => {
  const router = useRouter();
  return <LoadError onRetry={() => void router.invalidate()} />;
};

/** The page's shape, shown by the route only when loading takes a while. */
export const DirectoryPageSkeleton = () => {
  const { t } = useTranslation();
  return (
    <div className={styles.page}>
      <output className={styles.srOnly}>{t("directory.loading")}</output>
      <div className={styles.head} aria-hidden="true">
        <span className={`${styles.bone} ${styles.boneSum}`} />
        <span className={`${styles.bone} ${styles.boneButton}`} />
      </div>
      <div className={styles.tools} aria-hidden="true">
        <span className={`${styles.search} ${styles.bone} ${styles.boneSearch}`} />
        <div className={styles.stockRow}>
          <span className={`${styles.stockTabs} ${styles.bone} ${styles.boneTabs}`} />
        </div>
      </div>
      <div className={styles.body} aria-hidden="true">
        {/* Hidden below 80rem, like the filters it stands for. */}
        <div className={styles.filters}>
          <span className={`${styles.bone} ${styles.boneHeading}`} />
          {["a", "b", "c", "d", "e", "f"].map((line) => (
            <span key={line} className={`${styles.bone} ${styles.boneText}`} />
          ))}
        </div>
        <div className={styles.results}>
          <div className={styles.list}>
            {["a", "b", "c"].map((card) => (
              <YarnCardSkeleton key={card} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
