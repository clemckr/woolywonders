import type { Colorway, Fiber, YarnId, YarnListParams } from "@woolywonders/core";

import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { MAX_PAGE_LIMIT } from "@woolywonders/core";
import { Effect } from "effect";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { YarnService } from "#/features/directory/services/yarn-service.ts";
import { runtime } from "#/lib/runtime.ts";

type ColorwayJson = typeof Colorway.json.Type;
type Service = YarnService["Service"];

export const yarnsQueryOptions = queryOptions({
  queryKey: ["yarns"],
  queryFn: ({ signal }) =>
    runtime.runPromise(
      YarnService.use((yarn) => yarn.listYarns()),
      { signal },
    ),
});

export type YarnFilters = Omit<YarnListParams, "limit" | "offset">;

// The directory's yarns matching `filters`, a page at a time. Each page's
// `total` counts the whole filtered set. Pages are as large as the API allows.
export const filteredYarnsQueryOptions = (filters: YarnFilters) =>
  infiniteQueryOptions({
    queryKey: ["yarns", filters],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      runtime.runPromise(
        YarnService.use((yarn) =>
          yarn.listYarns({ ...filters, limit: MAX_PAGE_LIMIT, offset: pageParam }),
        ),
        { signal },
      ),
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((count, page) => count + page.items.length, 0);
      return loaded < last.total ? loaded : undefined;
    },
  });

// How many of the directory's yarns match `filters`, without loading them.
export const yarnCountQueryOptions = (filters: YarnFilters) =>
  queryOptions({
    queryKey: ["yarns", filters, "count"],
    queryFn: ({ signal }) =>
      runtime.runPromise(
        YarnService.use((yarn) => yarn.listYarns({ ...filters, limit: 1, offset: 0 })),
        { signal },
      ),
    select: (page) => page.total,
  });

export const colorwaysQueryOptions = (yarnId: YarnId) =>
  queryOptions({
    queryKey: ["colorways", yarnId],
    queryFn: ({ signal }) =>
      runtime.runPromise(
        YarnService.use((yarn) => yarn.listColorways(yarnId)),
        { signal },
      ),
  });

export const brandsQueryOptions = queryOptions({
  queryKey: ["brands"],
  queryFn: ({ signal }) =>
    runtime.runPromise(
      YarnService.use((yarn) => yarn.listBrands),
      { signal },
    ),
});

// Yarn rows show their brand's name and their colorways' count and color chips,
// so any change refreshes every list.
export function useInvalidateDirectoryQueries() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [["brands"], ["yarns"], ["colorways"]].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
}

// Mutations refresh the lists before their `mutate(…, { onSuccess })`
// callbacks run, so a closing dialog already sees the change. `runPromise`
// rejects with the failure itself, so errors carry their API error's tag.
export function useBrandMutations() {
  const invalidate = useInvalidateDirectoryQueries();

  const save = useMutation({
    mutationFn: (input: Parameters<Service["saveBrand"]>[0]) =>
      runtime.runPromise(YarnService.use((yarn) => yarn.saveBrand(input))),
    onSuccess: invalidate,
  });

  const remove = useMutation({
    mutationFn: (id: Parameters<Service["removeBrand"]>[0]) =>
      runtime.runPromise(YarnService.use((yarn) => yarn.removeBrand(id))),
    onSuccess: invalidate,
  });

  return { save, remove };
}

export function useYarnMutations() {
  const invalidate = useInvalidateDirectoryQueries();

  const save = useMutation({
    mutationFn: (input: Parameters<Service["saveYarn"]>[0]) =>
      runtime.runPromise(YarnService.use((yarn) => yarn.saveYarn(input))),
    onSuccess: invalidate,
  });

  const saveFull = useMutation({
    mutationFn: (input: Parameters<Service["saveFullYarn"]>[0]) =>
      runtime.runPromise(YarnService.use((yarn) => yarn.saveFullYarn(input))),
    onSuccess: invalidate,
  });

  const remove = useMutation({
    mutationFn: (id: Parameters<Service["removeYarn"]>[0]) =>
      runtime.runPromise(YarnService.use((yarn) => yarn.removeYarn(id))),
    onSuccess: invalidate,
  });

  // Refreshes even when only the photos failed, since the yarn was saved.
  const saveForm = useMutation({
    mutationFn: (input: Parameters<Service["saveYarnForm"]>[0]) =>
      runtime.runPromise(YarnService.use((yarn) => yarn.saveYarnForm(input))),
    onSuccess: invalidate,
  });

  return { save, saveFull, saveForm, remove };
}

// Saves `colorway`, or a new one on `yarnId`, then uploads its cover photo.
// `target` is the colorway being edited, including one created by a save
// whose photo upload failed, so retrying updates it rather than creating it twice.
export function useColorwayMutations(yarnId: YarnId, colorway: ColorwayJson | undefined) {
  const invalidate = useInvalidateDirectoryQueries();
  const [created, setCreated] = useState<ColorwayJson>();
  const target = colorway ?? created;

  const save = useMutation({
    mutationFn: (input: { name: string; exactColor: string; photo: File | undefined }) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const yarn = yield* YarnService;
          const saved = yield* yarn.saveColorway({ yarnId, colorway: target, ...input });
          setCreated(saved);
          return input.photo ? yield* yarn.setCoverPhoto(saved.id, input.photo) : saved;
        }),
      ),
    onSettled: invalidate,
  });

  const remove = useMutation({
    mutationFn: (id: ColorwayJson["id"]) =>
      runtime.runPromise(YarnService.use((yarn) => yarn.removeColorway(id))),
    onSuccess: invalidate,
  });

  return { target, save, remove };
}

// Fiber → its name in the user's language.
export function useFiberNames(): Record<typeof Fiber.Type, string> {
  const { t } = useTranslation();
  return {
    wool: t("directory.fibers.wool"),
    merino: t("directory.fibers.merino"),
    alpaca: t("directory.fibers.alpaca"),
    mohair: t("directory.fibers.mohair"),
    cashmere: t("directory.fibers.cashmere"),
    angora: t("directory.fibers.angora"),
    yak: t("directory.fibers.yak"),
    camel: t("directory.fibers.camel"),
    silk: t("directory.fibers.silk"),
    cotton: t("directory.fibers.cotton"),
    linen: t("directory.fibers.linen"),
    hemp: t("directory.fibers.hemp"),
    bamboo: t("directory.fibers.bamboo"),
    viscose: t("directory.fibers.viscose"),
    acrylic: t("directory.fibers.acrylic"),
    nylon: t("directory.fibers.nylon"),
    polyester: t("directory.fibers.polyester"),
    metallic: t("directory.fibers.metallic"),
    other: t("directory.fibers.other"),
  };
}

// "50 g", "121 m", "3 mm" in the user's language.
export function useUnitFormat() {
  const { i18n } = useTranslation();
  return (value: number, unit: "gram" | "meter" | "millimeter") =>
    new Intl.NumberFormat(i18n.resolvedLanguage, { style: "unit", unit }).format(value);
}
