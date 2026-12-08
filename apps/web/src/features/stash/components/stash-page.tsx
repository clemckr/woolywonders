import type { ColorwayId, SkeinId } from "@woolywonders/core";

import { useSuspenseQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Array, Option } from "effect";
import { Fragment, useLayoutEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { ColorwayGroup } from "#/features/stash/lib/stash-groups.ts";

import { Button } from "#/components/button.tsx";
import { ConfirmDelete } from "#/components/confirm-delete.tsx";
import { EmptyState } from "#/components/empty-state.tsx";
import { Field } from "#/components/field.tsx";
import { Icon } from "#/components/icon.tsx";
import { Tabs } from "#/components/tabs.tsx";
import { Tag } from "#/components/tag.tsx";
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
import {
  decodeCount,
  toDyeLot,
  useQuickAdd,
  useStash,
  useStashFormat,
} from "#/features/stash/hooks/use-skein.ts";
import { remainingValues } from "#/features/stash/lib/stash-groups.ts";

import { AddSkeinsDialog, LevelButton, shadeOf } from "./add-skeins-dialog.tsx";
import { Notches } from "./notches.tsx";
import styles from "./stash.module.css";
import { YarnGroup } from "./yarn-group.tsx";

type Tab = "all" | "open" | "low";

// Under one full skein left.
// Shelves are bottom-aligned, so the bottom edge identifies a line.
const bottom = (el: HTMLElement) => el.offsetTop + el.offsetHeight;
const isLow = (group: ColorwayGroup) => group.total < 100;
const isOpen = (group: ColorwayGroup) => group.total < group.skeinCount * 100;

// Stable, so it focuses the dye lot input once, when it replaces the label.
const focusOnMount = (input: HTMLInputElement | null) => input?.focus();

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
  const format = useStashFormat();
  const unit = useUnitFormat();
  const stash = useStash(search);
  const quickAdd = useQuickAdd(stash.onAdded);
  const {
    data: { items: yarns },
  } = useSuspenseQuery(yarnsQueryOptions);
  const [tab, setTab] = useState<Tab>("all");
  const [filters, setFilters] = useState(noFilters);
  const [picked, setPicked] = useState<SkeinId>();
  // Key of the dye lot the editor opens after: the last one on the selected lot's line,
  // so no lot moves when the editor opens. Measured in the DOM, where lines are known.
  const [editorAfter, setEditorAfter] = useState<string>();
  const [lotFor, setLotFor] = useState<ColorwayId>();
  // The dye lot being renamed or removed, by colorway and key.
  const [lotEdit, setLotEdit] = useState<{ colorway: ColorwayId; key: string }>();
  const [lotValue, setLotValue] = useState("");
  const [lotError, setLotError] = useState<string>();
  const [lotCount, setLotCount] = useState("1");
  const [adding, setAdding] = useState<"new">();

  const yarnById = new Map(yarns.map((item) => [item.yarn.id, item]));
  const facetsOf = (group: ColorwayGroup) => ({
    ...yarnFacets(yarnById.get(group.colorway.yarnId), [group.colorway.colorFamily]),
    inStock: group.skeinCount,
    remaining: group.dyeLots.flatMap((lot) => lot.skeins.map((skein) => skein.remaining)),
  });
  // The tabs count what the search and the filters leave.
  const scoped = stash.groups.filter((group) => matches(filters, facetsOf(group)));
  const groups = scoped.filter(
    (group) => tab === "all" || (tab === "open" ? isOpen(group) : isLow(group)),
  );
  useLayoutEffect(() => {
    const measure = () => {
      const selectedShelf = document.querySelector<HTMLElement>("[data-selected-lot]");
      const parent = selectedShelf?.parentElement;
      if (!selectedShelf || !parent) return setEditorAfter(undefined);
      const editor = parent.querySelector<HTMLElement>("[data-lot-editor]");
      if (editor) editor.style.display = "none";
      let last = selectedShelf;
      for (
        let el = selectedShelf.nextElementSibling;
        el instanceof HTMLElement;
        el = el.nextElementSibling
      ) {
        if (el.dataset.lotKey === undefined) continue;
        if (bottom(el) !== bottom(selectedShelf)) break;
        last = el;
      }
      if (editor) editor.style.display = "";
      setEditorAfter(last.dataset.lotKey);
    };
    measure();
    const parent = document.querySelector("[data-selected-lot]")?.parentElement;
    if (!parent) return;
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    return () => observer.disconnect();
  });
  const clearAll = () => {
    stash.setQuery("");
    setTab("all");
    setFilters(noFilters);
  };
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

  // Renaming to another lot's number merges the two; an empty number means no dye lot.
  const submitRename = (lot: ColorwayGroup["dyeLots"][number]) => {
    const dyeLot = toDyeLot(lotValue);
    if (Option.getOrElse(dyeLot, () => "") === lot.key) return setLotEdit(undefined);
    stash.renameDyeLot(lot, dyeLot, () => setLotEdit(undefined));
  };

  return (
    <Browse
      summary={
        <>
          <b>{stash.skeinCount}</b>{" "}
          {t("stash.skeins", { count: stash.skeinCount }).replace(/^\d+\s*/, "")}
          {" · "}
          <b>{stash.all.length}</b>{" "}
          {t("directory.colorwayCount", { count: stash.all.length }).replace(/^\d+\s*/, "")}
        </>
      }
      action={addButton}
      searchLabel={t("stash.search")}
      searchPlaceholder={t("stash.search")}
      query={stash.query}
      onQueryChange={stash.setQuery}
      tabs={
        <Tabs
          label={t("stash.filterLabel")}
          items={[
            { id: "all", label: t("stash.tabs.all"), count: scoped.length },
            { id: "open", label: t("stash.tabs.open"), count: scoped.filter(isOpen).length },
            { id: "low", label: t("stash.tabs.low"), count: scoped.filter(isLow).length },
          ]}
          value={tab}
          onValueChange={(value) => {
            setTab(value === "open" || value === "low" ? value : "all");
            setPicked(undefined);
          }}
        />
      }
      facets={stash.all.map(facetsOf)}
      picked={filters}
      onPickedChange={setFilters}
      chips={
        tab === "all"
          ? []
          : [{ key: "tab", label: t(`stash.tabs.${tab}`), remove: () => setTab("all") }]
      }
      onClearAll={clearAll}
      resultsLabel={t("stash.title")}
    >
      <div className={styles.listing}>
        <p className={styles.legend}>
          <span>{t("stash.legend")}</span>
          <Notches remaining={75} />
          <span>
            <b className={styles.num}>{format.percent(75)}</b> · {t("stash.legendHint")}
          </span>
        </p>

        <div className={styles.list}>
          {Object.values(Array.groupBy(groups, (group) => group.colorway.yarnId)).map((byYarn) => (
            <YarnGroup
              key={byYarn[0].colorway.yarnId}
              item={yarnById.get(byYarn[0].colorway.yarnId)}
              yarnName={byYarn[0].yarnName}
              brandName={byYarn[0].brandName}
              colorways={byYarn.map((group) => group.colorway)}
            >
              {byYarn.map((group) => {
                const yarn = yarnById.get(group.colorway.yarnId)?.yarn;
                let number = 0;
                const selected = group.dyeLots
                  .flatMap((lot) => lot.skeins.map((skein) => ({ skein, lot })))
                  .map((entry, index) => ({
                    skein: entry.skein,
                    lot: entry.lot,
                    number: index + 1,
                  }))
                  .find(({ skein }) => skein.id === picked);
                const low = isLow(group);
                const editedLot =
                  lotEdit?.colorway === group.colorway.id
                    ? group.dyeLots.find((lot) => lot.key === lotEdit.key)
                    : undefined;
                const fullName = `${group.yarnName} ${group.colorway.name}`;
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
                      <h3 className={styles.name}>{group.colorway.name}</h3>
                      <p className={styles.sub}>{`${group.yarnName} · ${group.brandName}`}</p>
                      <div className={styles.meta}>
                        {yarn && <YarnWeight weight={yarn.weight} />}
                        {yarn &&
                          Option.isSome(yarn.lengthMeters) &&
                          Option.isSome(yarn.weightGrams) && (
                            <span className={styles.yield}>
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
                      <span className={styles.removeAll}>
                        <ConfirmDelete
                          label={t("stash.removeAll")}
                          labelNamed={t("stash.removeAllLabel", { name: fullName })}
                          confirmLabel={t("stash.removeAllConfirm", { count: group.skeinCount })}
                          warning={t("stash.removeAllWarning", {
                            count: group.skeinCount,
                            name: fullName,
                          })}
                          disabled={stash.removePending}
                          onConfirm={() =>
                            stash.removeSkeins(
                              group.dyeLots.flatMap((lot) => lot.skeins),
                              t("stash.removedAll", { count: group.skeinCount, name: fullName }),
                            )
                          }
                        />
                      </span>
                    </div>

                    <div className={styles.shelves}>
                      {group.dyeLots.map((lot) => (
                        <Fragment key={lot.key}>
                          <div
                            className={styles.shelf}
                            data-lot-key={lot.key}
                            data-selected-lot={
                              lot.skeins.some((skein) => skein.id === picked) || undefined
                            }
                          >
                            {editedLot === lot ? (
                              <form
                                className={styles.lotEdit}
                                onSubmit={(event) => {
                                  event.preventDefault();
                                  submitRename(lot);
                                }}
                              >
                                <input
                                  className={styles.lotInput}
                                  aria-label={t("stash.lotNumber")}
                                  title={t("stash.editLotHint")}
                                  placeholder={t("stash.noDyeLot")}
                                  ref={focusOnMount}
                                  onKeyDown={(event) => {
                                    if (event.key === "Escape") setLotEdit(undefined);
                                  }}
                                  autoComplete="off"
                                  value={lotValue}
                                  onChange={(event) => setLotValue(event.target.value)}
                                />
                                <Button
                                  type="submit"
                                  variant="quiet"
                                  size="sm"
                                  icon="check"
                                  aria-label={t("stash.saveLot")}
                                  disabled={stash.renamePending}
                                />
                                <ConfirmDelete
                                  icon="delete"
                                  label={t("stash.removeLot")}
                                  confirmLabel={t("stash.removeAllConfirm", {
                                    count: lot.skeins.length,
                                  })}
                                  warning={t("stash.removeLotWarning", {
                                    count: lot.skeins.length,
                                    lot: format.dyeLot(lot.dyeLot),
                                  })}
                                  disabled={stash.removePending}
                                  onConfirm={() => {
                                    stash.removeSkeins(
                                      lot.skeins,
                                      t("stash.removedLot", { lot: format.dyeLot(lot.dyeLot) }),
                                    );
                                    setLotEdit(undefined);
                                  }}
                                />
                              </form>
                            ) : (
                              <button
                                type="button"
                                className={styles.dyeLot}
                                aria-label={t("stash.editLotLabel", {
                                  name: format.dyeLot(lot.dyeLot),
                                })}
                                onClick={() => {
                                  setLotEdit({ colorway: group.colorway.id, key: lot.key });
                                  setLotValue(lot.key);
                                  setLotError(undefined);
                                  setPicked(undefined);
                                  setLotFor(undefined);
                                }}
                              >
                                {format.dyeLot(lot.dyeLot)}
                                <Icon name="edit" size={14} />
                              </button>
                            )}
                            <div className={styles.shelfRow}>
                              {lot.skeins.map((skein) => {
                                number += 1;
                                const n = number;
                                const sel = skein.id === picked;
                                return (
                                  <Fragment key={skein.id}>
                                    <button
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
                                        setLotEdit(undefined);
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
                                  </Fragment>
                                );
                              })}
                              <button
                                type="button"
                                className={`${styles.ball} ${styles.ballAdd}`}
                                aria-label={t("stash.addToLotLabel", {
                                  name: format.dyeLot(lot.dyeLot),
                                })}
                                disabled={quickAdd.isPending}
                                onClick={() =>
                                  quickAdd.mutate({
                                    colorwayId: group.colorway.id,
                                    dyeLot: lot.dyeLot,
                                  })
                                }
                              >
                                <span className={styles.ballBox}>
                                  <span className={styles.plus}>
                                    <Icon name="plus" size={20} />
                                  </span>
                                </span>
                                <span className={`${styles.num} ${styles.pct}`}>
                                  {t("stash.addShort")}
                                </span>
                              </button>
                            </div>
                          </div>
                          {selected &&
                            (group.dyeLots.some((l) => l.key === editorAfter)
                              ? lot.key === editorAfter
                              : lot === selected.lot) && (
                              <div className={styles.editor} data-lot-editor>
                                <Button
                                  className={styles.editorClose}
                                  variant="quiet"
                                  size="sm"
                                  icon="close"
                                  aria-label={t("stash.close")}
                                  onClick={() => setPicked(undefined)}
                                />
                                <div className={styles.editorQ}>
                                  <p className={styles.editorTitle}>
                                    {t("stash.editorTitle", { number: selected.number })}
                                  </p>
                                  <p className={styles.editorNote}>
                                    {t("stash.editorNote", {
                                      lot: format.dyeLot(selected.lot.dyeLot),
                                    })}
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
                                </div>
                              </div>
                            )}
                        </Fragment>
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
                            setLotEdit(undefined);
                          }}
                        >
                          {t("stash.newLot")}
                        </Button>
                      </div>
                      {lotFor === group.colorway.id && (
                        <form
                          className={styles.editor}
                          onSubmit={(event) => {
                            event.preventDefault();
                            submitLot(group);
                          }}
                        >
                          <Button
                            className={styles.editorClose}
                            variant="quiet"
                            size="sm"
                            icon="close"
                            aria-label={t("stash.close")}
                            onClick={() => setLotFor(undefined)}
                          />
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
                              Option.isNone(decodeCount(lotCount))
                                ? t("stash.add.countInvalid")
                                : undefined
                            }
                            onChange={(event) => setLotCount(event.target.value)}
                          />
                          <div className={styles.editorActions}>
                            <Button type="submit" variant="secondary" size="sm" icon="plus">
                              {t("stash.addLot")}
                            </Button>
                          </div>
                        </form>
                      )}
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
                  </article>
                );
              })}
            </YarnGroup>
          ))}
        </div>
      </div>

      {groups.length === 0 && <NoMatch title={t("stash.noResults")} onClear={clearAll} />}

      {dialog}
    </Browse>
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
