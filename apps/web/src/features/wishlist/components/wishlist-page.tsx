import { useSuspenseQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Option } from "effect";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import type { WishlistSearch } from "#/features/wishlist/hooks/use-wish.ts";

import { Button } from "#/components/button.tsx";
import { Counter } from "#/components/counter.tsx";
import { EmptyState } from "#/components/empty-state.tsx";
import { Icon } from "#/components/icon.tsx";
import { YarnWeight } from "#/components/yarn-weight.tsx";
import {
  yarnsQueryOptions,
  useFiberNames,
  useUnitFormat,
} from "#/features/directory/hooks/use-yarn.ts";
import { formatComposition } from "#/features/directory/lib/form-values.ts";
import { FilImage } from "#/features/stash/components/stash-page.tsx";
import stash from "#/features/stash/components/stash.module.css";
import { useWishlist } from "#/features/wishlist/hooks/use-wish.ts";

import { AddWishDialog, BuyWishDialog } from "./wish-dialogs.tsx";
import styles from "./wishlist.module.css";

// Skipped until the API has them: projects (grouping, "lier à un projet"),
// and "déjà en stock".

/** Laines › Wishlist: one card per wished colorway, bought into the Stock in one tap. */
export const WishlistPage = ({ search }: { search: WishlistSearch }) => {
  const { t, i18n } = useTranslation();
  const id = useId();
  const unit = useUnitFormat();
  const fiberNames = useFiberNames();
  const wishlist = useWishlist(search);
  const {
    data: { items: yarns },
  } = useSuspenseQuery(yarnsQueryOptions);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);

  const term = query.trim().toLocaleLowerCase();
  const entries = wishlist.entries.filter(({ wish, yarnName, brandName }) =>
    [wish.colorway.name, yarnName, brandName].some((name) =>
      name.toLocaleLowerCase().includes(term),
    ),
  );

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
    <div className={stash.page}>
      <div className={stash.head}>
        <p className={stash.sum}>
          <b>{wishlist.entries.length}</b>{" "}
          {t("wishlist.count", { count: wishlist.entries.length }).replace(/^\d+\s*/, "")}
          {" · "}
          <b>{wishlist.skeinCount}</b>{" "}
          {t("wishlist.toBuy", { count: wishlist.skeinCount }).replace(/^\d+\s*/, "")}
        </p>
        {addButton}
      </div>

      <div className={stash.controls}>
        <div className={stash.search}>
          <label className={stash.srOnly} htmlFor={`${id}-search`}>
            {t("wishlist.search")}
          </label>
          <span className={stash.searchIcon}>
            <Icon name="recherche" size={22} />
          </span>
          <input
            id={`${id}-search`}
            className={stash.searchInput}
            type="search"
            autoComplete="off"
            placeholder={t("wishlist.search")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      </div>

      <div className={stash.list}>
        {entries.map((entry) => {
          const { wish } = entry;
          const yarn = yarns.find((item) => item.yarn.id === wish.colorway.yarnId)?.yarn;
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
                <h2 className={stash.name}>{entry.yarnName}</h2>
                <p className={stash.sub}>{`${wish.colorway.name} · ${entry.brandName}`}</p>
                <div className={stash.meta}>
                  {yarn && <YarnWeight weight={yarn.weight} />}
                  {yarn && Option.isSome(yarn.lengthMeters) && Option.isSome(yarn.weightGrams) && (
                    <span className={stash.yield}>
                      {`${unit(yarn.lengthMeters.value, "meter")} / ${unit(yarn.weightGrams.value, "gram")}`}
                    </span>
                  )}
                  {yarn && Option.isSome(yarn.composition) && (
                    <span>
                      {formatComposition(yarn.composition.value, fiberNames, i18n.resolvedLanguage)}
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
                  variant="quiet"
                  icon="coeur"
                  aria-label={`${t("wishlist.remove")} · ${wish.colorway.name}`}
                  disabled={wishlist.removePending}
                  onClick={() => wishlist.remove(entry)}
                />
              </div>
            </article>
          );
        })}
      </div>

      {entries.length === 0 && <p className={stash.none}>{t("wishlist.noResults")}</p>}

      {wishlist.toast && (
        <output className={stash.toast}>
          <span>{wishlist.toast.message}</span>
          {wishlist.toast.undo && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                wishlist.toast?.undo?.();
                wishlist.dismissToast();
              }}
            >
              {t("common.undo")}
            </Button>
          )}
        </output>
      )}
      {dialogs}
    </div>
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
        mood="oups"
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
