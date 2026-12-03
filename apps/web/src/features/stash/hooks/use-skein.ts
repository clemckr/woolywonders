import type { BrandId, Remaining } from "@woolywonders/core";

import { useForm, useStore } from "@tanstack/react-form";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ColorwayId, MAX_SKEINS_PER_ADD } from "@woolywonders/core";
import { Option, Schema } from "effect";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { ColorwayGroup, DyeLotGroup } from "#/features/stash/lib/stash-groups.ts";
import type { ColorwayChoice, SkeinJson } from "#/features/stash/services/stash-service.ts";

import { toast } from "#/components/toast.tsx";
import { yarnsQueryOptions } from "#/features/directory/hooks/use-yarn.ts";
import {
  dyeLotKey,
  filterGroups,
  findDyeLot,
  groupStash,
  splitTotal,
} from "#/features/stash/lib/stash-groups.ts";
import { StashService } from "#/features/stash/services/stash-service.ts";
import { runtime } from "#/lib/runtime.ts";

type RemainingValue = typeof Remaining.Type;
type Service = StashService["Service"];

// The dye lot shown next to the list, or instead of it on small screens.
export const StashSearch = Schema.Struct({
  colorway: Schema.optional(ColorwayId),
  lot: Schema.optional(Schema.String),
});
export type StashSearch = typeof StashSearch.Type;

export const skeinsQueryOptions = queryOptions({
  queryKey: ["skeins"],
  queryFn: ({ signal }) =>
    runtime.runPromise(
      StashService.use((stash) => stash.listSkeins),
      { signal },
    ),
});

// Under `colorways`, so the yarn mutations refresh it too.
export const colorwayChoicesQueryOptions = queryOptions({
  queryKey: ["colorways", "all"],
  queryFn: ({ signal }) =>
    runtime.runPromise(
      StashService.use((stash) => stash.listColorwayChoices),
      { signal },
    ),
});

// The stash page: grouped and filtered skeins, the dye lot shown in detail,
// remaining changes and removals, and the toasts that undo them.
export function useStash(search: StashSearch) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: skeins } = useSuspenseQuery(skeinsQueryOptions);
  const {
    data: { items: yarns },
  } = useSuspenseQuery(yarnsQueryOptions);
  const [query, setQuery] = useState("");
  const [brandIds, setBrandIds] = useState<ReadonlySet<BrandId | undefined>>(new Set());
  const [recent, setRecent] = useState<StashSearch>({});

  const all = groupStash(skeins, yarns);
  const groups = filterGroups(all, { query, brandIds });
  const brands = [
    ...new Map(all.flatMap(({ brandId, brandName }) => (brandId ? [[brandId, brandName]] : []))),
  ].map(([id, name]) => ({ id, name, checked: brandIds.has(id) }));

  // Without a selection, wide screens show the last added dye lot, then the first.
  const explicit = findDyeLot(all, search.colorway, search.lot);
  const selected =
    explicit ??
    findDyeLot(all, recent.colorway, recent.lot) ??
    findDyeLot(groups, groups[0]?.colorway.id, groups[0]?.dyeLots[0]?.key);

  // The selected colorway opens, and stays open once deselected.
  const selectedColorway = selected?.group.colorway.id;
  const [expanded, setExpanded] = useState<ReadonlySet<ColorwayId>>(
    () => new Set(selectedColorway ? [selectedColorway] : []),
  );
  const [shownColorway, setShownColorway] = useState(selectedColorway);
  if (selectedColorway !== shownColorway) {
    setShownColorway(selectedColorway);
    if (selectedColorway) setExpanded((ids) => new Set(ids).add(selectedColorway));
  }

  const toggleExpanded = (id: ColorwayId) =>
    setExpanded((ids) => {
      const next = new Set(ids);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const toggleBrand = (id: BrandId) =>
    setBrandIds((ids) => {
      const next = new Set(ids);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const showError = () => toast(t("errors.unknown"), { tone: "error" });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["skeins"] });

  const remainingMutation = useMutation({
    mutationFn: (input: { skein: SkeinJson; remaining: RemainingValue }) =>
      runtime.runPromise(
        StashService.use((stash) => stash.setRemaining(input.skein, input.remaining)),
      ),
    // Moves the picker at once; the refetch settles it either way.
    onMutate: ({ skein, remaining }) =>
      queryClient.setQueryData(skeinsQueryOptions.queryKey, (current) =>
        current?.map((each) => (each.id === skein.id ? { ...each, remaining } : each)),
      ),
    onError: showError,
    onSettled: invalidate,
  });

  const restoreMutation = useMutation({
    mutationFn: (restored: ReadonlyArray<SkeinJson>) =>
      runtime.runPromise(StashService.use((stash) => stash.restoreSkeins(restored))),
    onError: showError,
    onSettled: invalidate,
  });

  const removeMutation = useMutation({
    mutationFn: (removed: ReadonlyArray<SkeinJson>) =>
      runtime.runPromise(
        StashService.use((stash) => stash.removeSkeins(removed.map(({ id }) => id))),
      ),
    onError: showError,
    onSettled: invalidate,
  });

  // A skein, a dye lot or a whole colorway, with a toast that brings them back.
  const removeSkeins = (removed: ReadonlyArray<SkeinJson>, message: string) =>
    removeMutation.mutate(removed, {
      onSuccess: () =>
        toast(message, { tone: "success", undo: () => restoreMutation.mutate(removed) }),
    });

  const dyeLotMutation = useMutation({
    mutationFn: (input: { skeins: ReadonlyArray<SkeinJson>; dyeLot: Option.Option<string> }) =>
      runtime.runPromise(StashService.use((stash) => stash.setDyeLot(input.skeins, input.dyeLot))),
    onError: showError,
    onSettled: invalidate,
  });

  // Shows the new skeins' dye lot, with a toast that deletes them again.
  const onAdded = (added: ReadonlyArray<SkeinJson>) => {
    const [first] = added;
    if (!first) return;
    const lot = { colorway: first.colorwayId, lot: dyeLotKey(first.dyeLot) };
    setRecent(lot);
    if (explicit) void navigate({ to: "/stash", search: lot });
    toast(t("stash.add.added", { count: added.length, colorway: first.colorway.name }), {
      tone: "success",
      undo: () => removeMutation.mutate(added),
    });
  };

  return {
    isEmpty: skeins.length === 0,
    all,
    groups,
    skeinCount: groups.reduce((total, group) => total + group.skeinCount, 0),
    query,
    setQuery,
    brands,
    toggleBrand,
    isExpanded: (id: ColorwayId) => expanded.has(id),
    toggleExpanded,
    selected,
    detailOpen: explicit !== undefined,
    // Highlighted on small screens too, until another skein is added.
    isRecent: (group: ColorwayGroup, dyeLot: DyeLotGroup) =>
      group.colorway.id === recent.colorway && dyeLot.key === recent.lot,
    setRemaining: (skein: SkeinJson, remaining: RemainingValue) =>
      remainingMutation.mutate({ skein, remaining }),
    removeSkein: (skein: SkeinJson) => removeSkeins([skein], t("stash.detail.removed")),
    removeSkeins,
    renameDyeLot: (lot: DyeLotGroup, dyeLot: Option.Option<string>, onSuccess: () => void) =>
      dyeLotMutation.mutate({ skeins: lot.skeins, dyeLot }, { onSuccess }),
    renamePending: dyeLotMutation.isPending,
    removePending: removeMutation.isPending,
    onAdded,
  };
}

// Full skeins added straight to a dye lot, from the list: one by default.
export function useQuickAdd(onAdded: (added: ReadonlyArray<SkeinJson>) => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      colorwayId,
      dyeLot,
      count = 1,
    }: {
      colorwayId: ColorwayId;
      dyeLot: Option.Option<string>;
      count?: number;
    }) =>
      runtime.runPromise(
        StashService.use((stash) =>
          stash.addSkeins({ colorwayId, remaining: 100, lots: [{ dyeLot, count }] }),
        ),
      ),
    onSuccess: onAdded,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["skeins"] }),
  });
}

export const decodeCount = Schema.decodeUnknownOption(
  Schema.FiniteFromString.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 1, maximum: MAX_SKEINS_PER_ADD }),
  ),
);

export const toDyeLot = (value: string) => Option.liftPredicate(value.trim(), (lot) => lot !== "");

export interface LotValue {
  /** Keeps a row's inputs when an earlier row is removed. */
  readonly id: number;
  readonly dyeLot: string;
  readonly count: string;
}

// The add form: a colorway, unless given, then one or more dye lots with their
// count, and the remaining shared by every new skein.
export function useAddSkeins(options: {
  initial?: { choice: ColorwayChoice; dyeLot: Option.Option<string> };
  onAdded: (added: ReadonlyArray<SkeinJson>) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data: skeins = [] } = useQuery(skeinsQueryOptions);
  const [choice, setChoice] = useState(options.initial?.choice);
  const [nextId, setNextId] = useState(1);
  const picker = useColorwayChoices(!choice);

  // Every dye lot in one request: all of them or none.
  const add = useMutation({
    mutationFn: (input: Parameters<Service["addSkeins"]>[0]) =>
      runtime.runPromise(StashService.use((stash) => stash.addSkeins(input))),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["skeins"] }),
  });

  const defaultValues: { lots: Array<LotValue>; remaining: RemainingValue } = {
    lots: [
      {
        id: 0,
        dyeLot: Option.getOrElse(options.initial?.dyeLot ?? Option.none(), () => ""),
        count: "1",
      },
    ],
    remaining: 100,
  };
  const form = useForm({
    defaultValues,
    onSubmit: ({ value }) => {
      if (!choice) return;
      const lots: Array<{ dyeLot: Option.Option<string>; count: number }> = [];
      for (const lot of value.lots) {
        const count = decodeCount(lot.count);
        if (Option.isNone(count)) return;
        lots.push({ dyeLot: toDyeLot(lot.dyeLot), count: count.value });
      }
      const [first, ...rest] = lots;
      if (!first) return;
      add.mutate(
        { colorwayId: choice.colorway.id, remaining: value.remaining, lots: [first, ...rest] },
        { onSuccess: options.onAdded },
      );
    },
  });

  const countError = (value: string) =>
    Option.isNone(decodeCount(value)) ? t("stash.add.countInvalid") : undefined;

  const values = useStore(form.store, (state) => state.values);

  // "New dye lot for Ecru.", the skeins already in that dye lot, or a row above with the same one.
  const dyeLotDescription = (index: number) => {
    const row = values.lots[index];
    if (!choice || !row) return undefined;
    const lot = dyeLotKey(toDyeLot(row.dyeLot));
    if (values.lots.slice(0, index).some((each) => dyeLotKey(toDyeLot(each.dyeLot)) === lot))
      return t("stash.add.sameLot");
    const existing = skeins.filter(
      (skein) => skein.colorwayId === choice.colorway.id && dyeLotKey(skein.dyeLot) === lot,
    ).length;
    if (existing > 0) return t("stash.add.existingLot", { count: existing });
    return lot === ""
      ? t("stash.add.noLot")
      : t("stash.add.newLot", { colorway: choice.colorway.name });
  };

  const counts = values.lots.map((lot) => decodeCount(lot.count));
  const total = counts.reduce((sum, count) => sum + Option.getOrElse(count, () => 0), 0);

  return {
    choice,
    choose: setChoice,
    changeColorway: () => setChoice(undefined),
    picker,
    form,
    newLot: (): LotValue => {
      setNextId((id) => id + 1);
      return { id: nextId, dyeLot: "", count: "1" };
    },
    countError,
    dyeLotDescription,
    invalid: counts.some(Option.isNone),
    submitLabel: t("stash.add.submit", { count: Math.max(total, 1) }),
    pending: add.isPending,
    error: add.error,
  };
}

// Every colorway matching the query, with what the stash holds of it.
// Loads the colorways only while `enabled`.
export function useColorwayChoices(enabled: boolean) {
  const { t } = useTranslation();
  const format = useStashFormat();
  const { data: skeins = [] } = useQuery(skeinsQueryOptions);
  const [query, setQuery] = useState("");
  const choicesQuery = useQuery({ ...colorwayChoicesQueryOptions, enabled });

  const totals = new Map<ColorwayId, number>();
  for (const skein of skeins) {
    totals.set(skein.colorwayId, (totals.get(skein.colorwayId) ?? 0) + skein.remaining);
  }
  const term = query.trim().toLocaleLowerCase();
  const choices = (choicesQuery.data ?? [])
    .filter(({ colorway, yarnName, brandName }) =>
      [colorway.name, yarnName, brandName].some((name) => name.toLocaleLowerCase().includes(term)),
    )
    .map((each) => {
      const total = totals.get(each.colorway.id);
      return {
        choice: each,
        inStash: total !== undefined,
        held: total ? format.total(total) : t("stash.add.notInStash"),
      };
    });

  return { query, setQuery, choices, choicesLoading: choicesQuery.isPending };
}

// "100 %", "3 pelotes + 75 %", "Bain 4521", "5 pelotes · 2 bains".
export function useStashFormat() {
  const { t, i18n } = useTranslation();
  const percentFormat = new Intl.NumberFormat(i18n.resolvedLanguage, { style: "percent" });
  const percent = (remaining: number) => percentFormat.format(remaining / 100);

  const total = (sum: number) => {
    const split = splitTotal(sum);
    if (split.skeins === 0) return percent(split.percent);
    const skeins = t("stash.skeins", { count: split.skeins });
    return split.percent === 0
      ? skeins
      : t("stash.total", { skeins, percent: percent(split.percent) });
  };

  const dyeLot = (value: Option.Option<string>) =>
    Option.match(value, {
      onNone: () => t("stash.noDyeLot"),
      onSome: (name) => t("stash.dyeLot", { name }),
    });

  const counts = (group: ColorwayGroup) =>
    [
      t("stash.skeins", { count: group.skeinCount }),
      t("stash.dyeLots", { count: group.dyeLots.length }),
    ].join(" · ");

  return { percent, total, dyeLot, counts };
}
