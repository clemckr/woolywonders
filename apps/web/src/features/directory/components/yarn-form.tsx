import type { YarnListItem } from "@woolywonders/core";
import type { ReactNode } from "react";

import { Autocomplete } from "@base-ui/react/autocomplete";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { YarnWeight } from "@woolywonders/core";
import { Option, Predicate } from "effect";
import { Suspense, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import type { DraftError, PhotoDraft, YarnDraft } from "#/features/directory/lib/yarn-draft.ts";

import { Button } from "#/components/button.tsx";
import { Field } from "#/components/field.tsx";
import { Icon } from "#/components/icon.tsx";
import {
  brandsQueryOptions,
  colorwaysQueryOptions,
  useYarnMutations,
} from "#/features/directory/hooks/use-yarn.ts";
import {
  addPhotos,
  exactColorOf,
  newYarnDraft,
  toSaveInput,
  yarnDraftOf,
} from "#/features/directory/lib/yarn-draft.ts";

import styles from "./directory.module.css";

type Item = typeof YarnListItem.Type;

/** A titled group of fields: its title and hint in a column beside them. */
export const FormSection = ({
  title,
  hint,
  children,
}: {
  title: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
}) => {
  const id = useId();
  return (
    <fieldset className={styles.section} aria-labelledby={id}>
      <div className={styles.sectionHead}>
        <p id={id} className={styles.sectionTitle}>
          {title}
        </p>
        {hint && <p className={styles.sectionHint}>{hint}</p>}
      </div>
      <div className={styles.sectionBody}>{children}</div>
    </fieldset>
  );
};

/** What the summary line says once the form closes. */
export interface Outcome {
  readonly message: string;
  readonly error?: boolean;
}

const API_ERRORS = [
  "BrandLimitReached",
  "YarnLimitReached",
  "ColorwayLimitReached",
  "ColorwayNotFound",
  "YarnNotFound",
  "StorageQuotaExceeded",
  "InvalidImage",
  "TooManyRequests",
] as const;

export const errorKey = (error: unknown) =>
  API_ERRORS.find((tag) => Predicate.isTagged(error, tag)) ?? "unknown";

const filesOf = (list: FileList | null) => Array.from(list ?? []);

interface YarnEditorProps {
  /** The yarn to edit, or none for a new one. */
  item?: Item;
  /** A new yarn's brand, e.g. the one brand filtered on. */
  brandName?: string | undefined;
  onClose: (outcome?: Outcome) => void;
}

/** The edit form, in place of a yarn's card. */
export const YarnEditor = ({ item, brandName = "", onClose }: YarnEditorProps) => (
  <article className={`${styles.yarn} ${styles.yarnEditing}`} aria-label={item?.yarn.name}>
    {item ? (
      <Suspense fallback={<FormSkeleton name={item.yarn.name} />}>
        <LoadedEditor item={item} onClose={onClose} />
      </Suspense>
    ) : (
      <YarnForm initial={newYarnDraft(brandName)} onClose={onClose} />
    )}
  </article>
);

// While the yarn's colorways load: the real title, then the form's shape.
const FormSkeleton = ({ name }: { name: string }) => {
  const { t } = useTranslation();
  return (
    <div className={styles.edit}>
      <h3 className={styles.editTitle}>{t("directory.editor.editTitle", { name })}</h3>
      <output className={styles.srOnly}>{t("directory.loading")}</output>
      <div className={styles.editIdentity} aria-hidden="true">
        <span className={`${styles.bone} ${styles.boneSquare}`} />
        <div className={styles.editFields}>
          {["brand", "name", "composition"].map((field) => (
            <span key={field} className={styles.boneStack}>
              <span className={`${styles.bone} ${styles.boneText}`} style={{ width: 120 }} />
              <span className={`${styles.bone} ${styles.boneField}`} />
            </span>
          ))}
        </div>
      </div>
      <span className={`${styles.bone} ${styles.boneBand}`} aria-hidden="true" />
    </div>
  );
};

const LoadedEditor = ({ item, onClose }: { item: Item; onClose: YarnEditorProps["onClose"] }) => {
  const { t, i18n } = useTranslation();
  const { data: colorways } = useSuspenseQuery(colorwaysQueryOptions(item.yarn.id));
  const [initial] = useState(() =>
    yarnDraftOf(
      item,
      colorways.items,
      t("directory.fibers", { returnObjects: true }),
      i18n.resolvedLanguage,
    ),
  );
  return <YarnForm item={item} initial={initial} onClose={onClose} />;
};

interface YarnFormProps {
  item?: Item;
  initial: YarnDraft;
  onClose: YarnEditorProps["onClose"];
}

const YarnForm = ({ item, initial, onClose }: YarnFormProps) => {
  const { t } = useTranslation();
  const { data: brands } = useQuery(brandsQueryOptions);
  const { saveForm, remove } = useYarnMutations();
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<ReadonlyArray<DraftError>>([]);
  const [failure, setFailure] = useState<string>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [coverMessage, setCoverMessage] = useState("");
  const fiberNames = t("directory.fibers", { returnObjects: true });
  const pending = saveForm.isPending || remove.isPending;

  const patch = (changes: Partial<YarnDraft>, ...fixed: ReadonlyArray<DraftError>) => {
    setDraft((current) => ({ ...current, ...changes }));
    setErrors((current) => current.filter((error) => !fixed.includes(error)));
    setConfirmDelete(false);
  };
  const error = (field: DraftError, message: string) =>
    errors.includes(field) ? message : undefined;
  const onText =
    (key: keyof YarnDraft, ...fixed: ReadonlyArray<DraftError>) =>
    (event: { target: { value: string } }) =>
      patch({ [key]: event.target.value }, ...fixed);
  // A number input reports "" for text it can't parse, e.g. "12abc" in Firefox:
  // remember it, or an optional field would quietly save as empty. `onInput`,
  // since pasting such text into an empty field changes no value.
  const [unparsed, setUnparsed] = useState<ReadonlyArray<DraftError>>([]);
  const numberField = (key: "lengthMeters" | "weightGrams" | "hookSizeMm") => ({
    onChange: onText(key, key),
    onInput: (event: { currentTarget: { validity: ValidityState } }) => {
      const bad = event.currentTarget.validity.badInput;
      setUnparsed((current) => [
        ...current.filter((other) => other !== key),
        ...(bad ? [key] : []),
      ]);
      setErrors((current) => current.filter((other) => other !== key));
    },
  });

  const addYarnPhoto = (files: ReadonlyArray<File>) => {
    const { cover, ignored } = addPhotos({ cover: draft.cover, photos: [] }, files, 1);
    patch({ cover });
    setCoverMessage(ignored > 0 ? t("directory.editor.ignored", { count: ignored }) : "");
  };

  const submit = () => {
    setFailure(undefined);
    const input = toSaveInput(draft, fiberNames);
    if (input._tag === "Invalid" || unparsed.length > 0) {
      setErrors([...(input._tag === "Invalid" ? input.errors : []), ...unparsed]);
      return;
    }
    saveForm.mutate(
      { id: item?.yarn.id, ...input },
      {
        onSuccess: ({ yarn, photoError }) =>
          onClose(
            photoError
              ? {
                  message: t("directory.photoFailed", {
                    name: yarn.name,
                    reason: t(`errors.${errorKey(photoError)}`),
                  }),
                  error: true,
                }
              : { message: t("directory.saved", { name: yarn.name }) },
          ),
        onError: (cause) => setFailure(t(`errors.${errorKey(cause)}`)),
      },
    );
  };

  const deleteYarn = () => {
    if (!item) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    remove.mutate(item.yarn.id, {
      onSuccess: () => onClose({ message: t("directory.deleted", { name: item.yarn.name }) }),
      onError: (cause) => setFailure(t(`errors.${errorKey(cause)}`)),
    });
  };

  const title = item
    ? t("directory.editor.editTitle", { name: item.yarn.name })
    : t("directory.form.yarn.newTitle");

  return (
    <form
      className={`${styles.edit} ${styles.reveal}`}
      aria-label={title}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <h3 className={styles.editTitle}>{title}</h3>

      <div className={styles.editIdentity}>
        <fieldset className={styles.editPhoto}>
          <legend className={styles.srOnly}>{t("directory.editor.photoGroup")}</legend>
          {draft.cover ? (
            <PhotoSlot
              photo={draft.cover}
              alt={t("directory.editor.photoGroup")}
              removeLabel={t("directory.editor.photoRemove")}
              onRemove={() => patch({ cover: undefined })}
              onReplace={(files) => patch({ cover: addPhotos({ photos: [] }, files, 1).cover })}
            />
          ) : (
            <DropZone
              cover
              title={t("directory.editor.photoAdd")}
              subtitle={t("directory.editor.photoAddSub")}
              icon={<Icon name="camera" size={28} />}
              onFiles={addYarnPhoto}
            />
          )}
          {coverMessage && <output className={styles.photoMessage}>{coverMessage}</output>}
        </fieldset>
        <div className={styles.editFields}>
          <BrandField
            brands={brands?.items.map((brand) => brand.name) ?? []}
            value={draft.brandName}
            error={error("brandName", t("directory.editor.brandRequired"))}
            onChange={(brandName) => patch({ brandName }, "brandName")}
          />
          <Field
            label={t("directory.form.yarn.name")}
            value={draft.name}
            error={error("name", t("directory.editor.nameRequired"))}
            onChange={onText("name", "name")}
          />
          <Field
            label={t("directory.form.yarn.composition")}
            hint={t("directory.editor.compositionHint")}
            value={draft.composition}
            error={error("composition", t("directory.form.yarn.compositionInvalid"))}
            onChange={onText("composition", "composition")}
          />
        </div>
      </div>

      <FormSection title={t("directory.editor.onLabel")} hint={t("directory.editor.onLabelHint")}>
        <div className={styles.editSpecs}>
          <Field
            className={styles.specWide}
            label={t("directory.editor.weightClass")}
            value={draft.weight}
            onChange={(event) => {
              const weight = YarnWeight.literals.find((w) => w === event.target.value);
              if (weight) patch({ weight });
            }}
            render={
              <select>
                {YarnWeight.literals.map((weight, index) => (
                  <option key={weight} value={weight}>
                    {index} · {t(`directory.weights.${weight}`)}
                  </option>
                ))}
              </select>
            }
          />
          <Field
            label={t("directory.editor.lengthPerSkein")}
            suffix="m"
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            value={draft.lengthMeters}
            error={error("lengthMeters", t("directory.editor.lengthInvalid"))}
            {...numberField("lengthMeters")}
          />
          <Field
            label={t("directory.editor.skeinWeight")}
            suffix="g"
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            value={draft.weightGrams}
            error={error("weightGrams", t("directory.editor.gramsInvalid"))}
            {...numberField("weightGrams")}
          />
          <Field
            label={t("directory.editor.hook")}
            suffix="mm"
            type="number"
            inputMode="decimal"
            min={0.5}
            max={40}
            step={0.25}
            value={draft.hookSizeMm}
            error={error("hookSizeMm", t("directory.editor.hookInvalid"))}
            {...numberField("hookSizeMm")}
          />
        </div>
      </FormSection>

      <FormSection title={t("directory.editor.notes")} hint={t("directory.editor.notesHint")}>
        <Field
          multiline
          label={<span className={styles.srOnly}>{t("directory.editor.notes")}</span>}
          value={draft.notes}
          onChange={onText("notes")}
        />
      </FormSection>

      {failure && (
        <div className={styles.alert} role="alert">
          <Icon name="error" size={20} />
          {failure}
        </div>
      )}

      <div className={styles.editFoot}>
        {item && (
          <div className={styles.editFootStart}>
            <Button
              variant={confirmDelete ? "danger" : "quiet"}
              size="sm"
              disabled={pending}
              onClick={deleteYarn}
            >
              {confirmDelete ? t("directory.editor.deleteConfirm") : t("directory.editor.delete")}
            </Button>
            {confirmDelete && (
              <span>{t("directory.editor.deleteWarning", { count: item.colorwayCount })}</span>
            )}
          </div>
        )}
        <div className={styles.editFootEnd}>
          <Button variant="quiet" disabled={pending} onClick={() => onClose()}>
            {t("directory.form.cancel")}
          </Button>
          <Button variant="primary" icon="check" type="submit" disabled={pending}>
            {t("directory.form.save")}
          </Button>
        </div>
      </div>
    </form>
  );
};

// A brand by name: one of the user's, or a new one. Opens on click with every
// brand, the typed name narrowing it once it's no longer a whole brand's.
const BrandField = ({
  brands,
  value,
  error,
  onChange,
}: {
  brands: ReadonlyArray<string>;
  value: string;
  error: string | undefined;
  onChange: (name: string) => void;
}) => {
  const { t } = useTranslation();
  const query = value.trim().toLowerCase();
  const exact = brands.some((brand) => brand.toLowerCase() === query);
  return (
    <Autocomplete.Root
      items={brands}
      value={value}
      onValueChange={onChange}
      openOnInputClick
      filter={(brand: string) => exact || brand.toLowerCase().includes(query)}
    >
      <Field
        label={t("directory.form.yarn.brand")}
        hint={t("directory.editor.brandHint")}
        autoComplete="off"
        error={error}
        render={<Autocomplete.Input />}
      />
      <Autocomplete.Portal>
        <Autocomplete.Positioner className={styles.addPositioner} sideOffset={8} align="start">
          <Autocomplete.Popup className={`${styles.addPopup} ${styles.brandPopup}`}>
            <Autocomplete.List>
              {(brand: string) => (
                <Autocomplete.Item key={brand} value={brand} className={styles.brandItem}>
                  {brand}
                </Autocomplete.Item>
              )}
            </Autocomplete.List>
          </Autocomplete.Popup>
        </Autocomplete.Positioner>
      </Autocomplete.Portal>
    </Autocomplete.Root>
  );
};

/** The exact color: a native picker beside its hex code; an empty code means none. */
export const ColorPicker = ({
  value,
  fallback,
  onChange,
}: {
  value: string;
  /** What the chip shows while none is set: the family's color. */
  fallback: string;
  onChange: (hex: string) => void;
}) => {
  const { t } = useTranslation();
  const [touched, setTouched] = useState(false);
  const exact = exactColorOf(value);
  const invalid = touched && value.trim() !== "" && Option.isNone(exact);
  return (
    <div className={styles.picker}>
      <label
        className={`${styles.swatch} ${styles.pickerChip}`}
        style={{ background: Option.getOrElse(exact, () => fallback) }}
      >
        <span className={styles.srOnly}>{t("directory.form.colorway.exactColorPick")}</span>
        <input
          type="color"
          value={Option.getOrElse(exact, () => "#b8afc0")}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      <Field
        className={styles.pickerField}
        label={t("directory.form.colorway.exactColor")}
        value={value}
        hint={t("directory.form.colorway.exactColorDescription")}
        placeholder={t("directory.form.colorway.exactColorPlaceholder")}
        autoComplete="off"
        spellCheck={false}
        maxLength={7}
        error={invalid ? t("directory.form.colorway.exactColorInvalid") : undefined}
        onChange={(event) => {
          setTouched(false);
          onChange(event.target.value);
        }}
        onBlur={() => setTouched(true)}
      />
    </div>
  );
};

// A hidden file input opened by a button, so it's one tab stop.
const useFilePicker = (multiple: boolean, onFiles: (files: ReadonlyArray<File>) => void) => {
  const ref = useRef<HTMLInputElement>(null);
  const input = (
    <input
      ref={ref}
      type="file"
      accept="image/*"
      multiple={multiple}
      hidden
      onChange={(event) => {
        onFiles(filesOf(event.target.files));
        event.target.value = "";
      }}
    />
  );
  return { input, open: () => ref.current?.click() };
};

interface DropZoneProps {
  title: string;
  subtitle: string;
  icon: ReactNode;
  cover?: boolean;
  multiple?: boolean;
  onFiles: (files: ReadonlyArray<File>) => void;
}

export const DropZone = ({
  title,
  subtitle,
  icon,
  cover = false,
  multiple = false,
  onFiles,
}: DropZoneProps) => {
  const picker = useFilePicker(multiple, onFiles);
  return (
    <>
      <button
        type="button"
        className={cover ? `${styles.drop} ${styles.dropCover}` : styles.drop}
        onClick={picker.open}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          onFiles(filesOf(event.dataTransfer.files));
        }}
      >
        {icon}
        <span className={styles.dropTitle}>{title}</span>
        <span className={styles.dropSub}>{subtitle}</span>
      </button>
      {picker.input}
    </>
  );
};

interface PhotoSlotProps {
  photo: PhotoDraft;
  alt: string;
  badge?: string;
  removeLabel: string;
  onRemove: () => void;
  /** Offers “Replace” when given. */
  onReplace?: (files: ReadonlyArray<File>) => void;
  /** Offers to move the photo to an earlier or later place; a missing way is disabled. */
  move?:
    | { number: number; back?: (() => void) | undefined; forward?: (() => void) | undefined }
    | undefined;
}

export const PhotoSlot = ({
  photo,
  alt,
  badge,
  removeLabel,
  onRemove,
  onReplace,
  move,
}: PhotoSlotProps) => {
  const { t } = useTranslation();
  const picker = useFilePicker(false, onReplace ?? (() => undefined));
  return (
    <>
      <div className={styles.slotFrame}>
        <img src={photo.url} alt={alt} />
        {badge && <span className={styles.slotBadge}>{badge}</span>}
        <button
          type="button"
          className={styles.slotRemove}
          aria-label={removeLabel}
          onClick={onRemove}
        >
          <Icon name="close" size={16} />
        </button>
        {onReplace && (
          <button type="button" className={styles.slotReplace} onClick={picker.open}>
            {t("directory.editor.replace")}
          </button>
        )}
        {move && (
          <div className={styles.slotMove}>
            <button
              type="button"
              aria-label={t("directory.editor.photoEarlier", { number: move.number })}
              disabled={!move.back}
              onClick={move.back}
            >
              <Icon name="chevron-left" size={16} />
            </button>
            <button
              type="button"
              aria-label={t("directory.editor.photoLater", { number: move.number })}
              disabled={!move.forward}
              onClick={move.forward}
            >
              <Icon name="chevron-right" size={16} />
            </button>
          </div>
        )}
      </div>
      {onReplace && picker.input}
    </>
  );
};
