import type { YarnId } from "@woolywonders/core";
import type { ReactElement } from "react";

import { Menu } from "@base-ui/react/menu";
import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { YarnFilters } from "#/features/directory/hooks/use-yarn.ts";

import { Button } from "#/components/button.tsx";
import { EmptyState } from "#/components/empty-state.tsx";
import { Icon } from "#/components/icon.tsx";
import { Tabs } from "#/components/tabs.tsx";
import { toast } from "#/components/toast.tsx";
import {
  filteredYarnsQueryOptions,
  yarnCountQueryOptions,
  yarnsQueryOptions,
} from "#/features/directory/hooks/use-yarn.ts";

import type { Outcome } from "./yarn-form.tsx";

import browse from "./browse.module.css";
import { Browse, NoMatch, noFilters, yarnFacets } from "./browse.tsx";
import styles from "./directory.module.css";
import { YarnCard, YarnCardSkeleton } from "./yarn-card.tsx";
import { YarnEditor } from "./yarn-form.tsx";

type Stock = "all" | "owned" | "none";

/** Yarn › Directory: search, filters and the directory's yarns, each editable in place. */
export const DirectoryPage = ({
  focusedYarnId,
  importLink,
}: {
  focusedYarnId?: YarnId | undefined;
  /** The catalog import's `<Link>`, from the route so the page needs no router to render. */
  importLink?: ReactElement;
}) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [stock, setStock] = useState<Stock>("all");
  const [picked, setPicked] = useState(noFilters);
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

  const facets = everything.map((item) => yarnFacets(item));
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
      ? everything.find((item) => item.yarn.brandId === picked.brandId[0])?.brandName
      : undefined;
  const brandCount = new Set(everything.map((item) => item.yarn.brandId)).size;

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
    <Browse
      className={styles.page}
      summary={
        <>
          <b>{everyCount}</b>{" "}
          {t("directory.yarnCount", { count: everyCount }).replace(/^\d+\s*/, "")}
          {" · "}
          <b>{brandCount}</b> {t("directory.brands", { count: brandCount }).replace(/^\d+\s*/, "")}
        </>
      }
      action={addMenu}
      searchLabel={t("directory.searchLabel")}
      searchPlaceholder={t("directory.searchPlaceholder")}
      query={query}
      onQueryChange={(value) => {
        setQuery(value);
        setOutcome(undefined);
      }}
      tabs={
        <Tabs
          label={t("directory.stockLabel")}
          items={[
            { id: "all", label: t("directory.stock.all"), count: tabAll },
            { id: "owned", label: t("directory.stock.owned"), count: tabOwned },
            { id: "none", label: t("directory.stock.none"), count: tabAll - tabOwned },
          ]}
          value={stock}
          onValueChange={(value) => setStock(value === "owned" || value === "none" ? value : "all")}
        />
      }
      facets={facets}
      picked={picked}
      onPickedChange={setPicked}
      chips={
        stock === "all"
          ? []
          : [{ key: "stock", label: t(`directory.stock.${stock}`), remove: () => setStock("all") }]
      }
      onClearAll={clearAll}
      resultsLabel={t("directory.results")}
      busy={results.isPlaceholderData}
      notice={
        outcome?.error && (
          <p className={styles.alert} aria-hidden="true">
            <Icon name="error" size={20} />
            {outcome.message}
          </p>
        )
      }
    >
      {/* Always mounted, so screen readers announce errors. */}
      <output className={styles.srOnly}>{outcome?.message}</output>
      <div className={styles.list}>
        {editing === "new" && <YarnEditor brandName={onlyBrand} onClose={close} />}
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
        <NoMatch title={t("directory.noMatch.title")} onClear={clearAll} />
      )}
    </Browse>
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
    <div className={`${browse.page} ${styles.page}`}>
      <output className={styles.srOnly}>{t("directory.loading")}</output>
      <div className={browse.head} aria-hidden="true">
        <span className={`${styles.bone} ${styles.boneSum}`} />
        <span className={`${styles.bone} ${styles.boneButton}`} />
      </div>
      <div className={browse.top} aria-hidden="true">
        <div className={browse.tools}>
          <span className={`${browse.search} ${styles.bone} ${styles.boneSearch}`} />
          <div className={browse.tabsRow}>
            <span className={`${styles.bone} ${styles.boneTabs}`} />
          </div>
        </div>
        {/* Hidden below 80rem, like the filters it stands for. */}
        <div className={browse.filters}>
          <span className={`${styles.bone} ${styles.boneHeading}`} />
          {["a", "b", "c", "d", "e", "f"].map((line) => (
            <span key={line} className={`${styles.bone} ${styles.boneText}`} />
          ))}
        </div>
      </div>
      <div className={browse.results} aria-hidden="true">
        <div className={styles.list}>
          {["a", "b", "c"].map((card) => (
            <YarnCardSkeleton key={card} />
          ))}
        </div>
      </div>
    </div>
  );
};
