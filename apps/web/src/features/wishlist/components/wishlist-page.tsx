import { useSuspenseQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Array, Option } from "effect";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { WishEntry, WishlistSearch } from "#/features/wishlist/hooks/use-wish.ts";

import { Button } from "#/components/button.tsx";
import { Counter } from "#/components/counter.tsx";
import { EmptyState } from "#/components/empty-state.tsx";
import { YarnWeight } from "#/components/yarn-weight.tsx";
import {
  Browse,
  matches,
  NoMatch,
  noFilters,
  yarnFacets,
} from "#/features/directory/components/browse.tsx";
import {
  yarnsQueryOptions,
  useFiberNames,
  useUnitFormat,
} from "#/features/directory/hooks/use-yarn.ts";
import { formatComposition } from "#/features/directory/lib/form-values.ts";
import { FilImage } from "#/features/stash/components/stash-page.tsx";
import stash from "#/features/stash/components/stash.module.css";
import { YarnGroup } from "#/features/stash/components/yarn-group.tsx";
import { useWishlist } from "#/features/wishlist/hooks/use-wish.ts";

import { AddWishDialog, BuyWishDialog } from "./wish-dialogs.tsx";
import styles from "./wishlist.module.css";

// Skipped until the API has them: projects (grouping, "link to a project"),
// and "already in stash".

/** Yarn › Wishlist: one card per wished colorway, bought into the stash in one tap. */
export const WishlistPage = ({ search }: { search: WishlistSearch }) => {
  const { t, i18n } = useTranslation();
  const unit = useUnitFormat();
  const fiberNames = useFiberNames();
  const wishlist = useWishlist(search);
  const {
    data: { items: yarns },
  } = useSuspenseQuery(yarnsQueryOptions);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState(noFilters);
  const [adding, setAdding] = useState(false);

  const yarnById = new Map(yarns.map((item) => [item.yarn.id, item]));
  const facetsOf = ({ wish }: WishEntry) =>
    yarnFacets(yarnById.get(wish.colorway.yarnId), [wish.colorway.colorFamily]);
  const term = query.trim().toLocaleLowerCase();
  const entries = wishlist.entries.filter(
    (entry) =>
      [entry.wish.colorway.name, entry.yarnName, entry.brandName].some((name) =>
        name.toLocaleLowerCase().includes(term),
      ) && matches(filters, facetsOf(entry)),
  );
  const clearAll = () => {
    setQuery("");
    setFilters(noFilters);
  };

  const addButton = (
    <Button variant="primary" icon="plus" onClick={() => setAdding(true)}>
      {t("wishlist.add.title")}
    </Button>
  );
  const dialogs = (
    <>
      <AddWishDialog open={adding} onClose={() => setAdding(false)} onAdded={wishlist.onAdded} />
      <BuyWishDialog
        entry={wishlist.buying}
        open={wishlist.buyingOpen}
        onClose={wishlist.stopBuying}
        onBought={wishlist.onBought}
      />
    </>
  );

  if (wishlist.isEmpty)
    return (
      <>
        <EmptyState
          className={stash.none}
          title={t("wishlist.empty.title")}
          mascotLabel={t("directory.emptyMascot")}
          action={addButton}
        >
          {t("wishlist.empty.description")}
        </EmptyState>
        {dialogs}
      </>
    );

  return (
    <Browse
      summary={
        <>
          <b>{wishlist.entries.length}</b>{" "}
          {t("wishlist.count", { count: wishlist.entries.length }).replace(/^\d+\s*/, "")}
          {" · "}
          <b>{wishlist.skeinCount}</b>{" "}
          {t("wishlist.toBuy", { count: wishlist.skeinCount }).replace(/^\d+\s*/, "")}
        </>
      }
      action={addButton}
      searchLabel={t("wishlist.search")}
      searchPlaceholder={t("wishlist.search")}
      query={query}
      onQueryChange={setQuery}
      facets={wishlist.entries.map(facetsOf)}
      picked={filters}
      onPickedChange={setFilters}
      onClearAll={clearAll}
      resultsLabel={t("wishlist.title")}
    >
      <div className={`${stash.list} ${styles.list}`}>
        {Object.values(Array.groupBy(entries, (entry) => entry.wish.colorway.yarnId)).map(
          (byYarn) => (
            <YarnGroup
              key={byYarn[0].wish.colorway.yarnId}
              item={yarnById.get(byYarn[0].wish.colorway.yarnId)}
              yarnName={byYarn[0].yarnName}
              brandName={byYarn[0].brandName}
              colorways={byYarn.map((entry) => entry.wish.colorway)}
            >
              {byYarn.map((entry) => {
                const { wish } = entry;
                const yarn = yarnById.get(wish.colorway.yarnId)?.yarn;
                return (
                  <article
                    key={wish.id}
                    className={styles.row}
                    aria-label={`${entry.yarnName}, ${wish.colorway.name}`}
                  >
                    <div className={styles.img}>
                      <FilImage colorway={wish.colorway} />
                    </div>

                    <div className={styles.id}>
                      <h3 className={stash.name}>{wish.colorway.name}</h3>
                      <p className={stash.sub}>{`${entry.yarnName} · ${entry.brandName}`}</p>
                      <div className={stash.meta}>
                        {yarn && <YarnWeight weight={yarn.weight} />}
                        {yarn &&
                          Option.isSome(yarn.lengthMeters) &&
                          Option.isSome(yarn.weightGrams) && (
                            <span className={stash.yield}>
                              {`${unit(yarn.lengthMeters.value, "meter")} / ${unit(yarn.weightGrams.value, "gram")}`}
                            </span>
                          )}
                        {yarn && Option.isSome(yarn.composition) && (
                          <span>
                            {formatComposition(
                              yarn.composition.value,
                              fiberNames,
                              i18n.resolvedLanguage,
                            )}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className={styles.qty}>
                      <Counter
                        label={t("wishlist.quantityLabel", { name: wish.colorway.name })}
                        value={wish.quantity}
                        min={1}
                        max={999}
                        unit={t("stash.skeins", { count: wish.quantity }).replace(/^\d+\s*/, "")}
                        onValueChange={(quantity) => wishlist.setQuantity(wish, quantity)}
                      />
                    </div>

                    <div className={styles.act}>
                      <Button
                        variant="secondary"
                        icon="check"
                        onClick={() => wishlist.startBuying(entry)}
                      >
                        {t("wishlist.buy.title")}
                      </Button>
                      <Button
                        className={styles.remove}
                        variant="quiet"
                        icon="close"
                        aria-label={`${t("wishlist.remove")} · ${wish.colorway.name}`}
                        disabled={wishlist.removePending}
                        onClick={() => wishlist.remove(entry)}
                      />
                    </div>
                  </article>
                );
              })}
            </YarnGroup>
          ),
        )}
      </div>

      {entries.length === 0 && <NoMatch title={t("wishlist.noResults")} onClear={clearAll} />}

      {dialogs}
    </Browse>
  );
};

/** Shown by the route when the wishlist fails to load; retrying re-runs its loader. */
export const WishlistPageError = () => {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <div role="alert">
      <EmptyState
        className={stash.none}
        title={t("wishlist.loadError.title")}
        mood="oops"
        size={104}
        mascotLabel={t("directory.loadError.mascot")}
        action={
          <Button onClick={() => void router.invalidate()}>{t("directory.loadError.retry")}</Button>
        }
      >
        {t("directory.loadError.text")}
      </EmptyState>
    </div>
  );
};

/** Shown by the route only when loading takes a while. */
export const WishlistPageSkeleton = () => {
  const { t } = useTranslation();
  return (
    <div className={stash.page}>
      <output className={stash.srOnly}>{t("wishlist.loading")}</output>
      <div className={stash.list} aria-hidden="true">
        {["a", "b", "c"].map((card) => (
          <span key={card} className={`${styles.row} ${stash.bone}`} />
        ))}
      </div>
    </div>
  );
};
