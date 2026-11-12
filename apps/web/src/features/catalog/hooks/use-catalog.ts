import type {
  CatalogColorwayId,
  CatalogId,
  CatalogYarn,
  CatalogYarnId,
  Yarn,
} from "@woolywonders/core";

import {
  queryOptions,
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Array as Arr, Option } from "effect";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { CatalogService } from "#/features/catalog/services/catalog-service.ts";
import {
  useInvalidateDirectoryQueries,
  useUnitFormat,
} from "#/features/directory/hooks/use-yarn.ts";
import { formatComposition } from "#/features/directory/lib/form-values.ts";
import { runtime } from "#/lib/runtime.ts";

type YarnJson = typeof Yarn.json.Type;

export const catalogsQueryOptions = queryOptions({
  queryKey: ["catalog", "catalogs"],
  queryFn: ({ signal }) =>
    runtime.runPromise(
      CatalogService.use((catalog) => catalog.listCatalogs),
      { signal },
    ),
});

const catalogYarnsQueryOptions = (catalogId: CatalogId | undefined) =>
  queryOptions({
    queryKey: ["catalog", "yarns", catalogId],
    queryFn: catalogId
      ? ({ signal }) =>
          runtime.runPromise(
            CatalogService.use((catalog) => catalog.listYarns(catalogId)),
            { signal },
          )
      : skipToken,
  });

const catalogColorwaysQueryOptions = (yarnId: CatalogYarnId | undefined) =>
  queryOptions({
    queryKey: ["catalog", "colorways", yarnId],
    queryFn: yarnId
      ? ({ signal }) =>
          runtime.runPromise(
            CatalogService.use((catalog) => catalog.listColorways(yarnId)),
            { signal },
          )
      : skipToken,
  });

const matches = (name: string, query: string) =>
  name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());

// The import dialog: a catalog, then one of its yarns, then the colorways
// to import, all checked at first. Small screens show one step at a
// time, the selection deciding which; wide screens show all three.
export function useCatalogImport(options: { onImported: (yarn: YarnJson, count: number) => void }) {
  const { t, i18n } = useTranslation();
  const unit = useUnitFormat();
  const invalidateDirectory = useInvalidateDirectoryQueries();
  const queryClient = useQueryClient();
  const [catalogId, setCatalogId] = useState<CatalogId>();
  const [yarnId, setYarnId] = useState<CatalogYarnId>();
  const [catalogQuery, setCatalogQuery] = useState("");
  const [yarnQuery, setYarnQuery] = useState("");
  const [unchecked, setUnchecked] = useState<ReadonlySet<CatalogColorwayId>>(new Set());

  const catalogsQuery = useQuery(catalogsQueryOptions);
  const yarnsQuery = useQuery(catalogYarnsQueryOptions(catalogId));
  const colorwaysQuery = useQuery(catalogColorwaysQueryOptions(yarnId));

  const catalogs = catalogsQuery.data?.items ?? [];
  const yarns = yarnsQuery.data?.items ?? [];
  const colorways = colorwaysQuery.data ?? [];
  const catalogName = catalogs.find(({ catalog }) => catalog.id === catalogId)?.catalog.name;
  const yarn = yarns.find((item) => item.yarn.id === yarnId)?.yarn;
  const step = yarn ? 3 : catalogName ? 2 : 1;

  // "50 g / 160 m"
  const weightAndLength = (each: typeof CatalogYarn.json.Type) =>
    [
      Option.map(each.weightGrams, (grams) => unit(grams, "gram")),
      Option.map(each.lengthMeters, (meters) => unit(meters, "meter")),
    ]
      .flatMap(Option.toArray)
      .join(" / ");

  const catalogRows = catalogs
    .filter(({ catalog }) => matches(catalog.name, catalogQuery))
    .map((each) => ({
      catalog: each.catalog,
      colorChips: each.colorChips,
      selected: each.catalog.id === catalogId,
      meta: [
        t("directory.yarnCount", { count: each.yarnCount }),
        t("directory.colorwayCount", { count: each.colorwayCount }),
      ].join(" · "),
    }));

  const yarnRows = yarns
    .filter((each) => matches(each.yarn.name, yarnQuery))
    .map((each) => ({
      yarn: each.yarn,
      colorChips: each.colorChips,
      selected: each.yarn.id === yarnId,
      details: weightAndLength(each.yarn),
      status: Option.isSome(each.importedYarnId)
        ? t("catalog.alreadyImported")
        : t("directory.colorwayCount", { count: each.colorwayCount }),
    }));

  // Colorways already imported stay checked; the import skips them.
  const selectable = colorways.filter(({ imported }) => !imported).map(({ colorway }) => colorway);
  const checkedIds = selectable.filter(({ id }) => !unchecked.has(id)).map(({ id }) => id);
  const colorwayRows = colorways.map(({ colorway, imported }) => ({
    colorway,
    imported,
    checked: imported || !unchecked.has(colorway.id),
  }));
  const allChecked = selectable.length > 0 && checkedIds.length === selectable.length;
  const selection = t("catalog.selection", {
    count: checkedIds.length,
    total: selectable.length,
  });

  // "100 % coton · 50 g / 160 m · crochet 3 mm"
  const characteristics =
    yarn &&
    [
      Option.map(yarn.composition, (fibers) =>
        formatComposition(
          fibers,
          t("directory.fibers", { returnObjects: true }),
          i18n.resolvedLanguage,
        ),
      ),
      Option.liftPredicate(weightAndLength(yarn), (text) => text !== ""),
      Option.some(t("catalog.hookSize", { size: unit(yarn.hookSizeMm, "millimeter") })),
    ]
      .flatMap(Option.toArray)
      .join(" · ");

  const importMutation = useMutation({
    mutationFn: (input: Parameters<CatalogService["Service"]["importYarn"]>[0]) =>
      runtime.runPromise(CatalogService.use((catalog) => catalog.importYarn(input))),
    onSuccess: () =>
      Promise.all([
        invalidateDirectory(),
        queryClient.invalidateQueries({ queryKey: ["catalog"] }),
      ]),
  });

  const submit = () => {
    if (!yarn || !Arr.isArrayNonEmpty(checkedIds)) return;
    importMutation.mutate(
      { yarnId: yarn.id, colorwayIds: checkedIds },
      { onSuccess: (saved) => options.onImported(saved, checkedIds.length) },
    );
  };

  return {
    step,
    title:
      yarn?.name ??
      (catalogName ? t("catalog.catalogTitle", { catalog: catalogName }) : t("catalog.titleShort")),
    catalogName,
    yarn,
    banner: yarn ? t("catalog.importYarnHint", { yarn: yarn.name }) : t("catalog.importHint"),
    catalogQuery,
    setCatalogQuery,
    catalogRows,
    catalogsLoading: catalogsQuery.isPending,
    chooseCatalog: (id: CatalogId) => {
      setCatalogId(id);
      setYarnId(undefined);
      setYarnQuery("");
    },
    yarnQuery,
    setYarnQuery,
    yarnRows,
    yarnsLoading: yarnsQuery.isLoading,
    chooseYarn: (id: CatalogYarnId) => {
      setYarnId(id);
      setUnchecked(new Set());
    },
    characteristics,
    colorwayRows,
    colorwaysLoading: colorwaysQuery.isLoading,
    toggleColorway: (id: CatalogColorwayId) =>
      setUnchecked((ids) => {
        const next = new Set(ids);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    selection,
    selectableCount: selectable.length,
    allChecked,
    someChecked: checkedIds.length > 0 && !allChecked,
    toggleAll: () => setUnchecked(allChecked ? new Set(selectable.map(({ id }) => id)) : new Set()),
    back: () => (yarn ? setYarnId(undefined) : setCatalogId(undefined)),
    summary:
      catalogName && yarn
        ? t("catalog.summary", { selection, yarn: yarn.name, brand: catalogName })
        : undefined,
    submitLabel: yarn ? t("catalog.submit", { count: checkedIds.length }) : t("catalog.titleShort"),
    canSubmit: checkedIds.length > 0 && !importMutation.isPending,
    submit,
    error: importMutation.error,
  };
}

type Toast = { id: number; message: string; undo?: () => void; actionLabel?: string };

const TOAST_MS = 6000;

// "Safran importé avec 6 coloris. Voir" once the dialog closes.
export function useImportedToast() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [toast, setToast] = useState<Toast>();

  const onImported = (yarn: YarnJson, count: number) => {
    const id = Date.now();
    setToast({
      id,
      message: t("catalog.imported", { count, yarn: yarn.name }),
      actionLabel: t("catalog.view"),
      undo: () => void navigate({ to: "/directory", search: { yarn: yarn.id } }),
    });
    setTimeout(() => setToast((current) => (current?.id === id ? undefined : current)), TOAST_MS);
  };

  return { toast, onImported, dismiss: () => setToast(undefined) };
}
