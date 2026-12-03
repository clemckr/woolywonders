import type { Remaining } from "@woolywonders/core";

import { Dialog } from "@base-ui/react/dialog";
import { Option } from "effect";
import { useRef } from "react";
import { useTranslation } from "react-i18next";

import type { ColorwayChoice, SkeinJson } from "#/features/stash/services/stash-service.ts";

import { Button } from "#/components/button.tsx";
import { Field } from "#/components/field.tsx";
import { Icon } from "#/components/icon.tsx";
import { colorFamilyColors } from "#/features/directory/lib/form-values.ts";
import { useAddSkeins, useStashFormat } from "#/features/stash/hooks/use-skein.ts";
import { remainingValues } from "#/features/stash/lib/stash-groups.ts";

import { Notches } from "./notches.tsx";
import styles from "./stash.module.css";

export const shadeOf = (colorway: ColorwayChoice["colorway"]) =>
  Option.getOrElse(colorway.exactColor, () => colorFamilyColors[colorway.colorFamily]);

export const Swatch = ({ colorway }: { colorway: ColorwayChoice["colorway"] }) =>
  Option.isSome(colorway.coverPhoto) ? (
    <img className={styles.swatch} src={colorway.coverPhoto.value} alt="" />
  ) : (
    <span className={styles.swatch} style={{ background: shadeOf(colorway) }} aria-hidden="true" />
  );

export interface AddTarget {
  readonly choice: ColorwayChoice;
  readonly dyeLot: Option.Option<string>;
}

/** Step 1 picks the colorway (skipped when given), step 2 the dye lots with their count, and the remaining. */
const AddForm = ({
  initial,
  onAdded,
}: {
  initial: AddTarget | undefined;
  onAdded: (added: ReadonlyArray<SkeinJson>) => void;
}) => {
  const { t } = useTranslation();
  const format = useStashFormat();
  const add = useAddSkeins({ ...(initial && { initial }), onAdded });
  const { choice, picker } = add;
  const addLot = useRef<HTMLButtonElement>(null);

  if (!choice)
    return (
      <>
        <Dialog.Title className={styles.dialogTitle}>{t("stash.add.title")}</Dialog.Title>
        <p className={styles.dialogStep}>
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
        <ul className={styles.choices}>
          {picker.choices.map(({ choice: each, held, inStash }) => (
            <li key={each.colorway.id}>
              <button type="button" className={styles.choice} onClick={() => add.choose(each)}>
                <Swatch colorway={each.colorway} />
                <span className={styles.grow}>
                  <b>{each.colorway.name}</b>
                  <span className={styles.sub}>{`${each.brandName} · ${each.yarnName}`}</span>
                </span>
                <span className={styles.sub} data-held={inStash || undefined}>
                  {held}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {!picker.choicesLoading && picker.choices.length === 0 && (
          <p className={styles.sub}>{t("stash.add.noColorways")}</p>
        )}
      </>
    );

  return (
    <form
      className={styles.addForm}
      onSubmit={(event) => {
        event.preventDefault();
        void add.form.handleSubmit();
      }}
    >
      <Dialog.Title className={styles.dialogTitle}>{t("stash.add.title")}</Dialog.Title>
      <p className={styles.dialogStep}>
        {t("stash.add.step", { step: 2, label: t("stash.add.dyeLots") })}
      </p>
      <div className={styles.chosen}>
        <Swatch colorway={choice.colorway} />
        <span className={styles.grow}>
          <b>{choice.colorway.name}</b>
          <span className={styles.sub}>{`${choice.brandName} · ${choice.yarnName}`}</span>
        </span>
        {!initial && (
          <Button variant="quiet" size="sm" onClick={add.changeColorway}>
            {t("stash.add.change")}
          </Button>
        )}
      </div>
      <add.form.Field name="lots" mode="array">
        {(lots) => (
          <fieldset className={styles.lots}>
            <legend className={styles.srOnly}>{t("stash.add.dyeLots")}</legend>
            {lots.state.value.map((lot, index) => (
              <div key={lot.id} className={styles.lotRow}>
                <add.form.Field name={`lots[${index}].dyeLot`}>
                  {(field) => (
                    <Field
                      label={t("stash.add.dyeLot")}
                      placeholder={t("stash.add.dyeLotPlaceholder")}
                      hint={add.dyeLotDescription(index)}
                      value={field.state.value}
                      // oxlint-disable-next-line jsx-a11y/no-autofocus -- in a dialog; also after choosing the colorway, and on each added row
                      autoFocus
                      onBlur={field.handleBlur}
                      onChange={(event) => field.handleChange(event.target.value)}
                    />
                  )}
                </add.form.Field>
                <add.form.Field name={`lots[${index}].count`}>
                  {(field) => (
                    <Field
                      label={t("stash.add.lotCount")}
                      inputMode="numeric"
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(event) => field.handleChange(event.target.value)}
                      error={
                        field.state.meta.isTouched ? add.countError(field.state.value) : undefined
                      }
                    />
                  )}
                </add.form.Field>
                {lots.state.value.length > 1 && (
                  <Button
                    className={styles.lotRemove}
                    variant="quiet"
                    icon="close"
                    aria-label={t("stash.add.removeLot", { number: index + 1 })}
                    onClick={() => {
                      lots.removeValue(index);
                      addLot.current?.focus();
                    }}
                  />
                )}
              </div>
            ))}
            <Button
              ref={addLot}
              className={styles.lotAdd}
              variant="quiet"
              size="sm"
              icon="plus"
              onClick={() => lots.pushValue(add.newLot())}
            >
              {t("stash.add.addLot")}
            </Button>
          </fieldset>
        )}
      </add.form.Field>
      <add.form.Field name="remaining">
        {(field) => (
          <fieldset className={styles.levels}>
            <legend className={styles.legend}>{t("stash.add.remaining")}</legend>
            {remainingValues.map((value) => (
              <LevelButton
                key={value}
                value={value}
                pressed={field.state.value === value}
                onPick={() => field.handleChange(value)}
                label={format.percent(value)}
              />
            ))}
          </fieldset>
        )}
      </add.form.Field>
      {add.error && (
        <p role="alert" className={styles.error}>
          <Icon name="error" size={20} />
          {t("errors.unknown")}
        </p>
      )}
      <div className={styles.dialogActions}>
        <Dialog.Close render={<Button variant="quiet" />}>
          {t("directory.form.cancel")}
        </Dialog.Close>
        <Button type="submit" variant="primary" icon="plus" disabled={add.pending || add.invalid}>
          {add.submitLabel}
        </Button>
      </div>
    </form>
  );
};

export const LevelButton = ({
  value,
  pressed,
  onPick,
  label,
}: {
  value: typeof Remaining.Type;
  pressed: boolean;
  onPick: () => void;
  label: string;
}) => (
  <button type="button" className={styles.level} aria-pressed={pressed} onClick={onPick}>
    <Notches remaining={value} />
    <span className={styles.num}>{label}</span>
  </button>
);

export const AddSkeinsDialog = ({
  target,
  onClose,
  onAdded,
}: {
  /** `undefined`: closed; `"new"`: start by choosing the colorway. */
  target: AddTarget | "new" | undefined;
  onClose: () => void;
  onAdded: (added: ReadonlyArray<SkeinJson>) => void;
}) => {
  const { t } = useTranslation();
  const popup = useRef<HTMLDivElement>(null);
  return (
    <Dialog.Root open={target !== undefined} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className={styles.backdrop} />
        <Dialog.Popup
          ref={popup}
          className={styles.dialog}
          // The first field, rather than the close button.
          initialFocus={() => popup.current?.querySelector("input") ?? true}
        >
          <Dialog.Close
            className={styles.dialogClose}
            aria-label={t("directory.form.close")}
            render={<Button variant="quiet" icon="close" />}
          />
          {target !== undefined && (
            <AddForm
              initial={target === "new" ? undefined : target}
              onAdded={(added) => {
                onClose();
                onAdded(added);
              }}
            />
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
