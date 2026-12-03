import { Dialog } from "@base-ui/react/dialog";
import { useRef } from "react";
import { useTranslation } from "react-i18next";

import type { SkeinJson } from "#/features/stash/services/stash-service.ts";
import type { WishEntry } from "#/features/wishlist/hooks/use-wish.ts";
import type { WishJson } from "#/features/wishlist/services/wishlist-service.ts";

import { Button } from "#/components/button.tsx";
import { Field } from "#/components/field.tsx";
import { Icon } from "#/components/icon.tsx";
import { Swatch } from "#/features/stash/components/add-skeins-dialog.tsx";
import stash from "#/features/stash/components/stash.module.css";
import { useAddWish, useBuyWish } from "#/features/wishlist/hooks/use-wish.ts";

const Shell = ({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) => {
  const { t } = useTranslation();
  const popup = useRef<HTMLDivElement>(null);
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className={stash.backdrop} />
        <Dialog.Popup
          ref={popup}
          className={stash.dialog}
          // The first field, rather than the close button.
          initialFocus={() => popup.current?.querySelector("input") ?? true}
        >
          <Dialog.Close
            className={stash.dialogClose}
            aria-label={t("directory.form.close")}
            render={<Button variant="quiet" icon="close" />}
          />
          {children}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
};

const Cancel = () => {
  const { t } = useTranslation();
  return (
    <Dialog.Close render={<Button variant="quiet" />}>{t("directory.form.cancel")}</Dialog.Close>
  );
};

const AddForm = ({ onAdded }: { onAdded: (wish: WishJson) => void }) => {
  const { t } = useTranslation();
  const add = useAddWish({ onAdded });
  const { choice, picker } = add;

  if (!choice)
    return (
      <>
        <Dialog.Title className={stash.dialogTitle}>{t("wishlist.add.title")}</Dialog.Title>
        <p className={stash.dialogStep}>
          {t("stash.add.step", { step: 1, label: t("stash.add.chooseColorway") })}
        </p>
        <Field
          label={t("stash.add.colorway")}
          type="search"
          autoComplete="off"
          placeholder={t("stash.search")}
          value={picker.query}
          onChange={(event) => picker.setQuery(event.target.value)}
        />
        <ul className={stash.choices}>
          {picker.choices.map(({ choice: each, held, inStash }) => (
            <li key={each.colorway.id}>
              <button type="button" className={stash.choice} onClick={() => add.choose(each)}>
                <Swatch colorway={each.colorway} />
                <span className={stash.grow}>
                  <b>{each.colorway.name}</b>
                  <span className={stash.sub}>{`${each.brandName} · ${each.yarnName}`}</span>
                </span>
                <span className={stash.sub} data-held={inStash || undefined}>
                  {held}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {!picker.choicesLoading && picker.choices.length === 0 && (
          <p className={stash.sub}>{t("stash.add.noColorways")}</p>
        )}
      </>
    );

  return (
    <form
      className={stash.addForm}
      onSubmit={(event) => {
        event.preventDefault();
        void add.form.handleSubmit();
      }}
    >
      <Dialog.Title className={stash.dialogTitle}>{t("wishlist.add.title")}</Dialog.Title>
      <div className={stash.chosen}>
        <Swatch colorway={choice.colorway} />
        <span className={stash.grow}>
          <b>{choice.colorway.name}</b>
          <span className={stash.sub}>{`${choice.brandName} · ${choice.yarnName}`}</span>
        </span>
        <Button variant="quiet" size="sm" onClick={add.changeColorway}>
          {t("stash.add.change")}
        </Button>
      </div>
      <add.form.Field name="quantity">
        {(field) => (
          <Field
            label={t("stash.add.count")}
            inputMode="numeric"
            value={field.state.value}
            onBlur={field.handleBlur}
            onChange={(event) => field.handleChange(event.target.value)}
            error={field.state.meta.isTouched ? add.quantityError(field.state.value) : undefined}
          />
        )}
      </add.form.Field>
      {add.error && (
        <p role="alert" className={stash.error}>
          <Icon name="error" size={20} />
          {t("errors.unknown")}
        </p>
      )}
      <div className={stash.dialogActions}>
        <Cancel />
        <Button
          type="submit"
          variant="primary"
          icon="plus"
          disabled={add.pending || add.quantityError(add.form.state.values.quantity) !== undefined}
        >
          {add.submitLabel}
        </Button>
      </div>
    </form>
  );
};

export const AddWishDialog = ({
  open,
  onClose,
  onAdded,
}: {
  open: boolean;
  onClose: () => void;
  onAdded: (wish: WishJson) => void;
}) => (
  <Shell open={open} onClose={onClose}>
    {open && (
      <AddForm
        onAdded={(wish) => {
          onClose();
          onAdded(wish);
        }}
      />
    )}
  </Shell>
);

const BuyForm = ({
  entry,
  onBought,
}: {
  entry: WishEntry;
  onBought: (added: ReadonlyArray<SkeinJson>) => void;
}) => {
  const { t } = useTranslation();
  const buy = useBuyWish({ entry, onBought });
  const { colorway } = entry.wish;
  return (
    <form
      className={stash.addForm}
      onSubmit={(event) => {
        event.preventDefault();
        void buy.form.handleSubmit();
      }}
    >
      <Dialog.Title className={stash.dialogTitle}>{t("wishlist.buy.title")}</Dialog.Title>
      <div className={stash.chosen}>
        <Swatch colorway={colorway} />
        <span className={stash.grow}>
          <b>{colorway.name}</b>
          <span className={stash.sub}>{`${entry.brandName} · ${entry.yarnName}`}</span>
        </span>
      </div>
      <buy.form.Field name="dyeLot">
        {(field) => (
          <Field
            label={t("stash.add.dyeLot")}
            placeholder={t("stash.add.dyeLotPlaceholder")}
            hint={buy.description}
            value={field.state.value}
            onBlur={field.handleBlur}
            onChange={(event) => field.handleChange(event.target.value)}
            error={field.state.meta.isTouched ? buy.dyeLotError(field.state.value) : undefined}
          />
        )}
      </buy.form.Field>
      <buy.form.Field name="count">
        {(field) => (
          <Field
            label={t("stash.add.count")}
            inputMode="numeric"
            value={field.state.value}
            onBlur={field.handleBlur}
            onChange={(event) => field.handleChange(event.target.value)}
            error={field.state.meta.isTouched ? buy.countError(field.state.value) : undefined}
          />
        )}
      </buy.form.Field>
      {buy.error && (
        <p role="alert" className={stash.error}>
          <Icon name="error" size={20} />
          {t("errors.unknown")}
        </p>
      )}
      <div className={stash.dialogActions}>
        <Cancel />
        <Button type="submit" variant="primary" icon="check" disabled={buy.pending}>
          {buy.submitLabel}
        </Button>
      </div>
    </form>
  );
};

export const BuyWishDialog = ({
  entry,
  open,
  onClose,
  onBought,
}: {
  entry: WishEntry | undefined;
  open: boolean;
  onClose: () => void;
  onBought: (entry: WishEntry, added: ReadonlyArray<SkeinJson>) => void;
}) => (
  <Shell open={open} onClose={onClose}>
    {entry && open && <BuyForm entry={entry} onBought={(added) => onBought(entry, added)} />}
  </Shell>
);
