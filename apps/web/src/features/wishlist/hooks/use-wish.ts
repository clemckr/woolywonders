import { useForm, useStore } from "@tanstack/react-form";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Quantity, WishId } from "@woolywonders/core";
import { Option, Schema } from "effect";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { ColorwayChoice, SkeinJson } from "#/features/stash/services/stash-service.ts";
import type { WishJson } from "#/features/wishlist/services/wishlist-service.ts";

import { yarnsQueryOptions } from "#/features/directory/hooks/use-yarn.ts";
import { decodeCount, useColorwayChoices } from "#/features/stash/hooks/use-skein.ts";
import { WishlistService } from "#/features/wishlist/services/wishlist-service.ts";
import { runtime } from "#/lib/runtime.ts";

// The wish shown next to the list on wide screens.
export const WishlistSearch = Schema.Struct({ wish: Schema.optional(WishId) });
export type WishlistSearch = typeof WishlistSearch.Type;

export const wishesQueryOptions = queryOptions({
  queryKey: ["wishes"],
  queryFn: ({ signal }) =>
    runtime.runPromise(
      WishlistService.use((wishlist) => wishlist.listWishes),
      { signal },
    ),
});

// A wish with its yarn and brand for display.
export interface WishEntry {
  readonly wish: WishJson;
  readonly yarnName: string;
  readonly brandName: string;
}

interface Toast {
  readonly id: number;
  readonly message: string;
  readonly undo?: () => void;
}

const TOAST_MS = 6000;

// The wishlist page: the wishes, the one shown in detail or being bought,
// removals, and the toast that undoes them.
export function useWishlist(search: WishlistSearch) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: wishes } = useSuspenseQuery(wishesQueryOptions);
  const {
    data: { items: yarns },
  } = useSuspenseQuery(yarnsQueryOptions);
  // The wish in the bottom sheet, on small screens.
  // Kept once closed, so the sheet's content stays while it slides out.
  const [buying, setBuying] = useState<WishEntry>();
  const [buyingOpen, setBuyingOpen] = useState(false);
  const [toast, setToast] = useState<Toast>();

  const yarnsById = new Map(yarns.map((each) => [each.yarn.id, each]));
  const entries = wishes.map((wish): WishEntry => {
    const yarn = yarnsById.get(wish.colorway.yarnId);
    return { wish, yarnName: yarn?.yarn.name ?? "", brandName: yarn?.brandName ?? "" };
  });
  // Without a selection, the first wish.
  const selected = entries.find(({ wish }) => wish.id === search.wish) ?? entries[0];

  const showToast = (message: string, undo?: () => void) => {
    const id = Date.now();
    setToast({ id, message, ...(undo && { undo }) });
    setTimeout(() => setToast((current) => (current?.id === id ? undefined : current)), TOAST_MS);
  };
  const showError = () => showToast(t("errors.unknown"));

  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["wishes"] }),
      queryClient.invalidateQueries({ queryKey: ["skeins"] }),
    ]);

  const restoreMutation = useMutation({
    mutationFn: (wish: WishJson) =>
      runtime.runPromise(WishlistService.use((wishlist) => wishlist.restoreWish(wish))),
    onError: showError,
    onSettled: invalidate,
  });

  const quantityMutation = useMutation({
    mutationFn: (input: { wish: WishJson; quantity: number }) =>
      runtime.runPromise(
        WishlistService.use((wishlist) => wishlist.setQuantity(input.wish, input.quantity)),
      ),
    // Shows the new count at once; the refetch settles it either way.
    onMutate: ({ wish, quantity }) =>
      queryClient.setQueryData(wishesQueryOptions.queryKey, (current) =>
        current?.map((each) => (each.id === wish.id ? { ...each, quantity } : each)),
      ),
    onError: showError,
    onSettled: invalidate,
  });

  const removeMutation = useMutation({
    mutationFn: (wish: WishJson) =>
      runtime.runPromise(WishlistService.use((wishlist) => wishlist.removeWish(wish))),
    onError: showError,
    onSettled: invalidate,
  });

  const undoBuyMutation = useMutation({
    mutationFn: (input: { wish: WishJson; added: ReadonlyArray<SkeinJson> }) =>
      runtime.runPromise(WishlistService.use((wishlist) => wishlist.undoBuy(input))),
    onError: showError,
    onSettled: invalidate,
  });

  // The next wish takes the removed one's place in the detail.
  const deselect = () => {
    if (search.wish) void navigate({ to: "/wishlist", search: {}, replace: true });
  };

  const remove = ({ wish }: WishEntry) =>
    removeMutation.mutate(wish, {
      onSuccess: () => {
        deselect();
        showToast(t("wishlist.removed", { colorway: wish.colorway.name }), () =>
          restoreMutation.mutate(wish),
        );
      },
    });

  const onBought = ({ wish }: WishEntry, added: ReadonlyArray<SkeinJson>) => {
    setBuyingOpen(false);
    deselect();
    showToast(t("stash.add.added", { count: added.length, colorway: wish.colorway.name }), () =>
      undoBuyMutation.mutate({ wish, added }),
    );
  };

  const onAdded = (wish: WishJson) => {
    void navigate({ to: "/wishlist", search: { wish: wish.id }, replace: true });
    showToast(t("wishlist.added", { colorway: wish.colorway.name }));
  };

  return {
    isEmpty: entries.length === 0,
    entries,
    skeinCount: wishes.reduce((total, wish) => total + wish.quantity, 0),
    selected,
    isSelected: (entry: WishEntry) => entry === selected,
    buying,
    buyingOpen,
    startBuying: (entry: WishEntry) => {
      setBuying(entry);
      setBuyingOpen(true);
    },
    stopBuying: () => setBuyingOpen(false),
    setQuantity: (wish: WishJson, quantity: number) => quantityMutation.mutate({ wish, quantity }),
    remove,
    removePending: removeMutation.isPending,
    onBought,
    onAdded,
    toast,
    dismissToast: () => setToast(undefined),
  };
}

const toDyeLot = (value: string) => value.trim();

// "Je l'ai acheté": the dye lot and number of the skeins bought, the wished
// quantity by default.
export function useBuyWish(options: {
  entry: WishEntry;
  onBought: (added: ReadonlyArray<SkeinJson>) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const buy = useMutation({
    mutationFn: (input: { dyeLot: string; count: number }) =>
      runtime.runPromise(
        WishlistService.use((wishlist) => wishlist.buy({ wish: options.entry.wish, ...input })),
      ),
    onSuccess: options.onBought,
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["wishes"] }),
        queryClient.invalidateQueries({ queryKey: ["skeins"] }),
      ]),
  });

  const form = useForm({
    defaultValues: { dyeLot: "", count: String(options.entry.wish.quantity) },
    onSubmit: ({ value }) => {
      const count = decodeCount(value.count);
      const dyeLot = toDyeLot(value.dyeLot);
      if (dyeLot === "" || Option.isNone(count)) return;
      buy.mutate({ dyeLot, count: count.value });
    },
  });

  const dyeLotError = (value: string) =>
    toDyeLot(value) === "" ? t("wishlist.buy.dyeLotRequired") : undefined;
  const countError = (value: string) =>
    Option.isNone(decodeCount(value)) ? t("stash.add.countInvalid") : undefined;

  const values = useStore(form.store, (state) => state.values);
  const count = Option.getOrElse(decodeCount(values.count), () => 1);
  const dyeLot = toDyeLot(values.dyeLot);

  return {
    form,
    dyeLotError,
    countError,
    // "Crée 2 Pelotes à 100 % dans ton Stock, toutes du Bain 6014. Le Souhait disparaît ensuite."
    description:
      dyeLot === "" ? t("wishlist.buy.noDyeLot") : t("wishlist.buy.description", { count, dyeLot }),
    submitLabel: t("wishlist.buy.submit", { count }),
    pending: buy.isPending,
    error: buy.error,
  };
}

const decodeQuantity = Schema.decodeUnknownOption(
  Schema.FiniteFromString.pipe(Schema.decodeTo(Quantity)),
);

// The add form: a colorway not wished for yet, then how many skeins.
export function useAddWish(options: { onAdded: (wish: WishJson) => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data: wishes = [] } = useQuery(wishesQueryOptions);
  const [choice, setChoice] = useState<ColorwayChoice>();
  const picker = useColorwayChoices(!choice);

  const wished = new Set(wishes.map((wish) => wish.colorwayId));
  const choices = picker.choices.filter((each) => !wished.has(each.choice.colorway.id));

  const add = useMutation({
    mutationFn: (input: { choice: ColorwayChoice; quantity: number }) =>
      runtime.runPromise(
        WishlistService.use((wishlist) =>
          wishlist.addWish({ colorwayId: input.choice.colorway.id, quantity: input.quantity }),
        ),
      ),
    onSuccess: options.onAdded,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["wishes"] }),
  });

  const form = useForm({
    defaultValues: { quantity: "1" },
    onSubmit: ({ value }) => {
      const quantity = decodeQuantity(value.quantity);
      if (!choice || Option.isNone(quantity)) return;
      add.mutate({ choice, quantity: quantity.value });
    },
  });

  const quantityError = (value: string) =>
    Option.isNone(decodeQuantity(value)) ? t("wishlist.add.quantityInvalid") : undefined;

  const quantity = useStore(form.store, (state) => state.values.quantity);

  return {
    choice,
    choose: setChoice,
    changeColorway: () => setChoice(undefined),
    picker: { ...picker, choices },
    form,
    quantityError,
    submitLabel: t("wishlist.add.submit", {
      count: Option.getOrElse(decodeQuantity(quantity), () => 1),
    }),
    pending: add.isPending,
    error: add.error,
  };
}
