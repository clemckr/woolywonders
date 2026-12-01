import type { ColorwayId, SkeinId } from "@woolywonders/core";

import { useSuspenseQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Option } from "effect";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import type { ColorwayGroup } from "#/features/stash/lib/stash-groups.ts";

import { Button } from "#/components/button.tsx";
import { EmptyState } from "#/components/empty-state.tsx";
import { Field } from "#/components/field.tsx";
import { Icon } from "#/components/icon.tsx";
import { Tabs } from "#/components/tabs.tsx";
import { Tag } from "#/components/tag.tsx";
import { YarnWeight } from "#/components/yarn-weight.tsx";
import {
  yarnsQueryOptions,
  useFiberNames,
  useUnitFormat,
} from "#/features/directory/hooks/use-yarn.ts";
import { formatComposition } from "#/features/directory/lib/form-values.ts";
import {
  decodeCount,
  useQuickAdd,
  useStash,
  useStashFormat,
} from "#/features/stash/hooks/use-skein.ts";
import { remainingValues } from "#/features/stash/lib/stash-groups.ts";

import { AddSkeinsDialog, LevelButton, shadeOf } from "./add-skeins-dialog.tsx";
import { Notches } from "./notches.tsx";
import styles from "./stash.module.css";

type Tab = "all" | "open" | "low";

const isLow = (group: ColorwayGroup) => group.total <= 100;
const isOpen = (group: ColorwayGroup) => group.total < group.skeinCount * 100;

/** The colorway's photo, else a skein drawn in its color. */
export const FilImage = ({ colorway }: { colorway: ColorwayGroup["colorway"] }) => {
  if (Option.isSome(colorway.coverPhoto))
    return <img className={styles.photo} src={colorway.coverPhoto.value} alt="" />;
  const color = shadeOf(colorway);
  return (
    <span
      className={styles.drawn}
      style={{ background: `color-mix(in srgb, ${color} 22%, var(--surface-raised))` }}
    >
      <svg viewBox="0 0 80 80" aria-hidden="true">
        <path className={styles.tail} d="M54 54 C62 62 68 68 82 68" style={{ stroke: color }} />
        <circle cx="38" cy="38" r="24" style={{ fill: color }} />
        <g className={styles.strands}>
          <ellipse cx="38" cy="38" rx="22" ry="7" transform="rotate(-32 38 38)" />
          <ellipse cx="38" cy="38" rx="22" ry="14" transform="rotate(-32 38 38)" />
          <ellipse cx="38" cy="38" rx="22" ry="6" transform="rotate(52 38 38)" />
          <ellipse cx="38" cy="38" rx="22" ry="12" transform="rotate(52 38 38)" />
        </g>
        <circle className={styles.edge} cx="38" cy="38" r="23.5" />
      </svg>
    </span>
  );
};

/** Yarn › Stash: one card per colorway, its skeins on a shelf per dye lot. */
export const StashPage = ({ search }: { search: Parameters<typeof useStash>[0] }) => {
  const { t, i18n } = useTranslation();
  const id = useId();
  const format = useStashFormat();
  const unit = useUnitFormat();
  const stash = useStash(search);
  const quickAdd = useQuickAdd(stash.onAdded);
  const {
    data: { items: yarns },
  } = useSuspenseQuery(yarnsQueryOptions);
  const [tab, setTab] = useState<Tab>("all");
  const [picked, setPicked] = useState<SkeinId>();
  const [lotFor, setLotFor] = useState<ColorwayId>();
  const [lotValue, setLotValue] = useState("");
  const [lotError, setLotError] = useState<string>();
  const [lotCount, setLotCount] = useState("1");
  const [adding, setAdding] = useState<"new">();

  const groups = stash.groups.filter(
    (group) => tab === "all" || (tab === "open" ? isOpen(group) : isLow(group)),
  );
  const eq = new Intl.NumberFormat(i18n.resolvedLanguage, { maximumFractionDigits: 2 });
  const fiberNames = useFiberNames();

  const addButton = (
    <Button variant="primary" icon="plus" onClick={() => setAdding("new")}>
      {t("stash.add.title")}
    </Button>
  );
  const dialog = (
    <AddSkeinsDialog target={adding} onClose={() => setAdding(undefined)} onAdded={stash.onAdded} />
  );

  if (stash.isEmpty)
    return (
      <>
        <EmptyState
          className={styles.none}
          title={t("stash.empty.title")}
          mascotLabel={t("directory.emptyMascot")}
          action={addButton}
        >
          {t("stash.empty.description")}
        </EmptyState>
        {dialog}
      </>
    );

  const submitLot = (group: ColorwayGroup) => {
    const name = lotValue.trim();
    if (!name) return setLotError(t("stash.lotRequired"));
    if (group.dyeLots.some((lot) => lot.key === name)) return setLotError(t("stash.lotExists"));
    const count = decodeCount(lotCount);
    if (Option.isNone(count)) return;
    quickAdd.mutate({
      colorwayId: group.colorway.id,
      dyeLot: Option.some(name),
      count: count.value,
    });
    setLotFor(undefined);
  };

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <p className={styles.sum}>
          <b>{stash.skeinCount}</b>{" "}
          {t("stash.skeins", { count: stash.skeinCount }).replace(/^\d+\s*/, "")}
          {" · "}
          <b>{stash.groups.length}</b>{" "}
          {t("directory.colorwayCount", { count: stash.groups.length }).replace(/^\d+\s*/, "")}
        </p>
        {addButton}
      </div>

      <div className={styles.controls}>
        <div className={styles.search}>
          <label className={styles.srOnly} htmlFor={`${id}-search`}>
            {t("stash.search")}
          </label>
          <span className={styles.searchIcon}>
            <Icon name="search" size={22} />
          </span>
          <input
            id={`${id}-search`}
            className={styles.searchInput}
            type="search"
            autoComplete="off"
            placeholder={t("stash.search")}
            value={stash.query}
            onChange={(event) => stash.setQuery(event.target.value)}
          />
        </div>
        <Tabs
          label={t("stash.filterLabel")}
          items={[
            { id: "all", label: t("stash.tabs.all"), count: stash.groups.length },
            { id: "open", label: t("stash.tabs.open"), count: stash.groups.filter(isOpen).length },
            { id: "low", label: t("stash.tabs.low"), count: stash.groups.filter(isLow).length },
          ]}
          value={tab}
          onValueChange={(value) => {
            setTab(value === "open" || value === "low" ? value : "all");
            setPicked(undefined);
          }}
        />
      </div>

      <p className={styles.legend}>
        <span>{t("stash.legend")}</span>
        <Notches remaining={75} />
        <span>
          <b className={styles.num}>{format.percent(75)}</b> · {t("stash.legendHint")}
        </span>
      </p>

      <div className={styles.list}>
        {groups.map((group) => {
          const yarn = yarns.find((item) => item.yarn.id === group.colorway.yarnId)?.yarn;
          let number = 0;
          const selected = group.dyeLots
            .flatMap((lot) => lot.skeins.map((skein) => ({ skein, lot })))
            .map((entry, index) => ({ skein: entry.skein, lot: entry.lot, number: index + 1 }))
            .find(({ skein }) => skein.id === picked);
          const low = isLow(group);
          return (
            <article
              key={group.colorway.id}
              className={styles.fil}
              aria-label={`${group.yarnName}, ${group.colorway.name}`}
            >
              <div className={styles.img}>
                <FilImage colorway={group.colorway} />
              </div>

              <div className={styles.idCol}>
                <h2 className={styles.name}>{group.yarnName}</h2>
                <p className={styles.sub}>{`${group.colorway.name} · ${group.brandName}`}</p>
                <div className={styles.meta}>
                  {yarn && <YarnWeight weight={yarn.weight} />}
                  {yarn && Option.isSome(yarn.lengthMeters) && Option.isSome(yarn.weightGrams) && (
                    <span className={styles.yield}>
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

              <div className={styles.shelves}>
                {group.dyeLots.map((lot) => (
                  <div key={lot.key} className={styles.shelf}>
                    <span className={styles.dyeLot}>{format.dyeLot(lot.dyeLot)}</span>
                    <div className={styles.shelfRow}>
                      {lot.skeins.map((skein) => {
                        number += 1;
                        const n = number;
                        const sel = skein.id === picked;
                        return (
                          <button
                            key={skein.id}
                            type="button"
                            className={styles.ball}
                            data-selected={sel || undefined}
                            aria-expanded={sel}
                            aria-label={t("stash.skeinLabel", {
                              number: n,
                              percent: format.percent(skein.remaining),
                            })}
                            onClick={() => {
                              setPicked(sel ? undefined : skein.id);
                              setLotFor(undefined);
                            }}
                          >
                            <span className={styles.ballBox}>
                              <span className={styles.cran}>
                                <span
                                  className={styles.pastille}
                                  style={{ background: shadeOf(group.colorway) }}
                                />
                                <Notches remaining={skein.remaining} />
                              </span>
                            </span>
                            <span className={`${styles.num} ${styles.pct}`}>
                              {format.percent(skein.remaining)}
                            </span>
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        className={`${styles.ball} ${styles.ballAdd}`}
                        aria-label={t("stash.addToLotLabel", { name: format.dyeLot(lot.dyeLot) })}
                        disabled={quickAdd.isPending}
                        onClick={() =>
                          quickAdd.mutate({ colorwayId: group.colorway.id, dyeLot: lot.dyeLot })
                        }
                      >
                        <span className={styles.ballBox}>
                          <span className={styles.plus}>
                            <Icon name="plus" size={20} />
                          </span>
                        </span>
                        <span className={`${styles.num} ${styles.pct}`}>{t("stash.addShort")}</span>
                      </button>
                    </div>
                  </div>
                ))}
                <div className={styles.shelfNew}>
                  <Button
                    variant="quiet"
                    size="sm"
                    icon="plus"
                    aria-label={t("stash.newLotLabel", {
                      name: `${group.yarnName} ${group.colorway.name}`,
                    })}
                    onClick={() => {
                      setLotFor(group.colorway.id);
                      setLotValue("");
                      setLotCount("1");
                      setLotError(undefined);
                      setPicked(undefined);
                    }}
                  >
                    {t("stash.newLot")}
                  </Button>
                </div>
              </div>

              <div className={styles.total}>
                <span className={styles.eq}>
                  {eq.format(group.total / 100)}
                  <small>{t("stash.unit")}</small>
                </span>
                <Tag tone={low ? "warning" : "success"}>
                  {low ? t("stash.status.low") : t("stash.status.ok")}
                </Tag>
              </div>

              {selected && (
                <div className={styles.editor}>
                  <div className={styles.editorQ}>
                    <p className={styles.editorTitle}>
                      {t("stash.editorTitle", { number: selected.number })}
                    </p>
                    <p className={styles.editorNote}>
                      {t("stash.editorNote", { lot: format.dyeLot(selected.lot.dyeLot) })}
                    </p>
                  </div>
                  <fieldset className={styles.levels}>
                    <legend className={styles.srOnly}>{t("stash.levels")}</legend>
                    {remainingValues.map((value) => (
                      <LevelButton
                        key={value}
                        value={value}
                        pressed={selected.skein.remaining === value}
                        onPick={() => stash.setRemaining(selected.skein, value)}
                        label={format.percent(value)}
                      />
                    ))}
                  </fieldset>
                  <div className={styles.editorActions}>
                    <Button
                      variant="danger"
                      size="sm"
                      icon="minus"
                      disabled={stash.removePending}
                      onClick={() => stash.removeSkein(selected.skein)}
                    >
                      {t("stash.remove")}
                    </Button>
                    <Button
                      variant="quiet"
                      size="sm"
                      icon="close"
                      aria-label={t("stash.close")}
                      onClick={() => setPicked(undefined)}
                    />
                  </div>
                </div>
              )}

              {lotFor === group.colorway.id && (
                <form
                  className={styles.editor}
                  onSubmit={(event) => {
                    event.preventDefault();
                    submitLot(group);
                  }}
                >
                  <div className={styles.editorQ}>
                    <p className={styles.editorTitle}>
                      {t("stash.newLotTitle", { name: group.yarnName })}
                    </p>
                    <p className={styles.editorNote}>{t("stash.lotHint")}</p>
                  </div>
                  <Field
                    className={styles.lotField}
                    label={t("stash.lotNumber")}
                    value={lotValue}
                    error={lotError}
                    onChange={(event) => {
                      setLotValue(event.target.value);
                      setLotError(undefined);
                    }}
                  />
                  <Field
                    className={styles.lotField}
                    label={t("stash.add.count")}
                    inputMode="numeric"
                    value={lotCount}
                    error={
                      Option.isNone(decodeCount(lotCount)) ? t("stash.add.countInvalid") : undefined
                    }
                    onChange={(event) => setLotCount(event.target.value)}
                  />
                  <div className={styles.editorActions}>
                    <Button type="submit" variant="secondary" size="sm" icon="plus">
                      {t("stash.addLot")}
                    </Button>
                    <Button
                      variant="quiet"
                      size="sm"
                      icon="close"
                      aria-label={t("stash.close")}
                      onClick={() => setLotFor(undefined)}
                    />
                  </div>
                </form>
              )}
            </article>
          );
        })}
      </div>

      {groups.length === 0 && <p className={styles.none}>{t("stash.noResults")}</p>}

      {stash.toast && (
        <output className={styles.toast}>
          <span>{stash.toast.message}</span>
          {stash.toast.undo && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                stash.toast?.undo?.();
                stash.dismissToast();
              }}
            >
              {t("common.undo")}
            </Button>
          )}
        </output>
      )}
      {dialog}
    </div>
  );
};

const LoadError = ({ onRetry }: { onRetry: () => void }) => {
  const { t } = useTranslation();
  return (
    <div role="alert">
      <EmptyState
        className={styles.none}
        title={t("stash.loadError.title")}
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

/** Shown by the route when the stash fails to load; retrying re-runs its loader. */
export const StashPageError = () => {
  const router = useRouter();
  return <LoadError onRetry={() => void router.invalidate()} />;
};

/** Shown by the route only when loading takes a while. */
export const StashPageSkeleton = () => {
  const { t } = useTranslation();
  return (
    <div className={styles.page}>
      <output className={styles.srOnly}>{t("stash.loading")}</output>
      <div className={styles.list} aria-hidden="true">
        {["a", "b", "c"].map((card) => (
          <span key={card} className={`${styles.fil} ${styles.bone}`} />
        ))}
      </div>
    </div>
  );
};
