import type { CatalogColorwayId, CatalogId, CatalogYarnId, ColorFamily } from "@woolywonders/core";

import { queryOptions, skipToken, useQueryClient } from "@tanstack/react-query";
import { Array as Arr } from "effect";
import { useState } from "react";

import { CatalogService } from "#/features/catalog/services/catalog-service.ts";
import { useInvalidateDirectoryQueries } from "#/features/directory/hooks/use-yarn.ts";
import { runtime } from "#/lib/runtime.ts";

export const catalogsQueryOptions = queryOptions({
  queryKey: ["catalog", "catalogs"],
  queryFn: ({ signal }) =>
    runtime.runPromise(
      CatalogService.use((catalog) => catalog.listCatalogs),
      { signal },
    ),
});

export const catalogYarnsQueryOptions = (catalogId: CatalogId | undefined) =>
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

export const catalogColorwaysQueryOptions = (yarnId: CatalogYarnId | undefined) =>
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

// What the review step needs about a checked colorway, plain so it can be
// kept in sessionStorage.
export interface Pick {
  id: CatalogColorwayId;
  name: string;
  colorFamily: typeof ColorFamily.Type;
  exactColor: string | null;
  coverPhoto: string | null;
  catalogId: CatalogId;
  catalogName: string;
  yarnId: CatalogYarnId;
  yarnName: string;
}

export const groupByYarn = (picks: ReadonlyArray<Pick>) => {
  const groups = new Map<CatalogYarnId, Array<Pick>>();
  for (const pick of picks) groups.set(pick.yarnId, [...(groups.get(pick.yarnId) ?? []), pick]);
  return groups;
};

const STORAGE_KEY = "woolywonders.catalog-import";

const load = (): ReadonlyArray<Pick> => {
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const SEEN_KEY = "woolywonders.catalog-import-seen";

const loadSeen = (): ReadonlyArray<CatalogYarnId> => {
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(SEEN_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const save = (key: string, value: unknown) => {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode: the selection lasts until the page closes.
  }
};

// The selection, in the order picked, kept across steps and reloads.
// `seen` are the yarns whose colorways were checked on first visit, so that
// unchecking one is not undone by coming back.
export function useImportSelection() {
  const [picks, setPicks] = useState(load);
  const [seen, setSeen] = useState(loadSeen);
  const update = (next: ReadonlyArray<Pick>) => {
    setPicks(next);
    save(STORAGE_KEY, next);
  };
  return {
    picks,
    seen,
    // Checks every given colorway the first time a yarn is opened.
    checkOnFirstVisit: (yarnId: CatalogYarnId, added: ReadonlyArray<Pick>) => {
      if (seen.includes(yarnId)) return;
      const nextSeen = [...seen, yarnId];
      setSeen(nextSeen);
      save(SEEN_KEY, nextSeen);
      update([...picks, ...added.filter((a) => !picks.some(({ id }) => id === a.id))]);
    },
    forgetVisits: () => {
      setSeen([]);
      save(SEEN_KEY, []);
    },
    ids: new Set(picks.map(({ id }) => id)),
    add: (added: ReadonlyArray<Pick>) =>
      update([...picks, ...added.filter((a) => !picks.some(({ id }) => id === a.id))]),
    remove: (removed: ReadonlySet<CatalogColorwayId>) =>
      update(picks.filter(({ id }) => !removed.has(id))),
  };
}

// One request per yarn, in selection order. Stops at the first failure and
// returns what was imported, so the rest stays selected.
export function useImportPicks() {
  const invalidateDirectory = useInvalidateDirectoryQueries();
  const queryClient = useQueryClient();
  return async (picks: ReadonlyArray<Pick>) => {
    const done = new Set<CatalogColorwayId>();
    let failure: unknown;
    try {
      for (const [yarnId, group] of groupByYarn(picks)) {
        const colorwayIds = group.map(({ id }) => id);
        if (!Arr.isArrayNonEmpty(colorwayIds)) continue;
        // Sequential on purpose: the first failure stops the rest.
        // oxlint-disable-next-line no-await-in-loop
        await runtime.runPromise(
          CatalogService.use((catalog) => catalog.importYarn({ yarnId, colorwayIds })),
        );
        for (const id of colorwayIds) done.add(id);
      }
    } catch (error) {
      failure = error;
    }
    if (done.size > 0)
      await Promise.all([
        invalidateDirectory(),
        queryClient.invalidateQueries({ queryKey: ["catalog"] }),
      ]);
    return { done, failure };
  };
}
