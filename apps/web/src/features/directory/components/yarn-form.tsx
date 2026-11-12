import type { YarnListItem } from "@woolywonders/core";
import type { ReactNode } from "react";

import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { ColorFamily, YarnWeight } from "@woolywonders/core";
import { Option, Predicate } from "effect";
import { Suspense, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import type {
  ColorwayDraft,
  DraftError,
  PhotoDraft,
  YarnDraft,
} from "#/features/directory/lib/yarn-draft.ts";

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
  MAX_PHOTOS_PER_COLORWAY,
  newColorwayDraft,
  newYarnDraft,
  swatchColor,
  toSaveInput,
  yarnDraftOf,
} from "#/features/directory/lib/yarn-draft.ts";

import styles from "./directory.module.css";
import { CameraIcon } from "./yarn-card.tsx";

type Item = typeof YarnListItem.Type;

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

const errorKey = (error: unknown) =>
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
  const id = useId();
  const { data: brands } = useQuery(brandsQueryOptions);
  const { saveForm, remove } = useYarnMutations();
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<ReadonlyArray<DraftError>>([]);
  const [failure, setFailure] = useState<string>();
  const [openKey, setOpenKey] = useState<string>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [coverMessage, setCoverMessage] = useState("");
  const fiberNames = t("directory.fibers", { returnObjects: true });
  const pending = saveForm.isPending || remove.isPending;

  const patch = (changes: Partial<YarnDraft>, ...fixed: ReadonlyArray<DraftError>) => {
    setDraft((current) => ({ ...current, ...changes }));
    setErrors((current) => current.filter((error) => !fixed.includes(error)));
    setConfirmDelete(false);
  };
  const patchColorway = (key: string, changes: Partial<ColorwayDraft>) =>
    patch(
      {
        colorways: draft.colorways.map((colorway) =>
          colorway.key === key ? { ...colorway, ...changes } : colorway,
        ),
      },
      "colorwaysIncomplete",
    );
  const error = (field: DraftError, message: string) =>
    errors.includes(field) ? message : undefined;
  const onText =
    (key: keyof YarnDraft, ...fixed: ReadonlyArray<DraftError>) =>
    (event: { target: { value: string } }) =>
      patch({ [key]: event.target.value }, ...fixed);

  const addYarnPhoto = (files: ReadonlyArray<File>) => {
    const { cover, ignored } = addPhotos({ cover: draft.cover, photos: [] }, files, 1);
    patch({ cover });
    setCoverMessage(ignored > 0 ? t("directory.editor.ignored", { count: ignored }) : "");
  };

  const submit = () => {
    setFailure(undefined);
    const input = toSaveInput(draft, fiberNames);
    if (input._tag === "Invalid") {
      setErrors(input.errors);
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
      <datalist id={`${id}-brands`}>
        {brands?.items.map((brand) => (
          <option key={brand.id} value={brand.name}>
            {brand.name}
          </option>
        ))}
      </datalist>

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
              icon={<CameraIcon size={28} />}
              onFiles={addYarnPhoto}
            />
          )}
          {coverMessage && <output className={styles.photoMessage}>{coverMessage}</output>}
        </fieldset>
        <div className={styles.editFields}>
          <Field
            label={t("directory.form.yarn.brand")}
            hint={t("directory.editor.brandHint")}
            list={`${id}-brands`}
            autoComplete="off"
            value={draft.brandName}
            error={error("brandName", t("directory.editor.brandRequired"))}
            onChange={onText("brandName", "brandName")}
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

      <div className={styles.editSpecs}>
        <Field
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
          inputMode="decimal"
          value={draft.lengthMeters}
          error={error("lengthMeters", t("directory.editor.lengthInvalid"))}
          onChange={onText("lengthMeters", "lengthMeters")}
        />
        <Field
          label={t("directory.editor.skeinWeight")}
          suffix="g"
          inputMode="decimal"
          value={draft.weightGrams}
          error={error("weightGrams", t("directory.editor.gramsInvalid"))}
          onChange={onText("weightGrams", "weightGrams")}
        />
        <Field
          label={t("directory.editor.hook")}
          suffix="mm"
          inputMode="decimal"
          value={draft.hookSizeMm}
          error={error("hookSizeMm", t("directory.editor.hookInvalid"))}
          onChange={onText("hookSizeMm", "hookSizeMm")}
        />
      </div>

      <Field
        multiline
        label={t("directory.editor.notes")}
        hint={t("directory.editor.notesHint")}
        value={draft.notes}
        onChange={onText("notes")}
      />

      <fieldset className={styles.fieldset}>
        <legend>
          {t("directory.colorways")} <span className={styles.num}>({draft.colorways.length})</span>
        </legend>
        <p className={styles.hint}>{t("directory.editor.colorwaysHint")}</p>
        <div className={styles.colorwayList}>
          {draft.colorways.map((colorway) => (
            <ColorwayRow
              key={colorway.key}
              colorway={colorway}
              open={openKey === colorway.key}
              invalid={errors.includes("colorwaysIncomplete")}
              onToggle={() => setOpenKey(openKey === colorway.key ? undefined : colorway.key)}
              onChange={(changes) => patchColorway(colorway.key, changes)}
              onRemove={() =>
                patch(
                  { colorways: draft.colorways.filter((other) => other.key !== colorway.key) },
                  "colorwaysIncomplete",
                )
              }
            />
          ))}
        </div>
        <div>
          <Button
            size="sm"
            icon="plus"
            onClick={() => {
              const colorway = newColorwayDraft();
              patch({ colorways: [...draft.colorways, colorway] }, "colorwaysRequired");
              setOpenKey(colorway.key);
            }}
          >
            {t("directory.editor.addColorway")}
          </Button>
        </div>
      </fieldset>

      {(errors.includes("colorwaysRequired") ||
        errors.includes("colorwaysIncomplete") ||
        failure) && (
        <div className={styles.alert} role="alert">
          <Icon name="erreur" size={20} />
          {failure ??
            (errors.includes("colorwaysRequired")
              ? t("directory.editor.colorwayRequired")
              : t("directory.editor.colorwayIncomplete"))}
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

interface ColorwayRowProps {
  colorway: ColorwayDraft;
  open: boolean;
  /** Marks the row's empty name or family, after a save attempt. */
  invalid: boolean;
  onToggle: () => void;
  onChange: (changes: Partial<ColorwayDraft>) => void;
  onRemove: () => void;
}

const ColorwayRow = ({
  colorway,
  open,
  invalid,
  onToggle,
  onChange,
  onRemove,
}: ColorwayRowProps) => {
  const { t } = useTranslation();
  const id = useId();
  const [message, setMessage] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  // The list scrolls, so an opened row, e.g. one just added, may be out of view.
  useEffect(() => {
    if (open) ref.current?.scrollIntoView({ block: "nearest" });
  }, [open]);
  const label = colorway.name.trim() || t("directory.editor.thisColorway");
  const photoCount = (colorway.cover ? 1 : 0) + colorway.photos.length;
  const slotsLeft = MAX_PHOTOS_PER_COLORWAY - 1 - colorway.photos.length;
  const extras = [
    photoCount > 0 ? t("directory.photoCount", { count: photoCount }) : "",
    colorway.notes.trim() ? t("directory.editor.notesShort") : "",
  ]
    .filter(Boolean)
    .join(", ");
  const exactColor = exactColorOf(colorway.exactColor);
  const hexValid = colorway.exactColor.trim() === "" || Option.isSome(exactColor);

  const add = (files: ReadonlyArray<File>) => {
    const { cover, photos, ignored } = addPhotos(colorway, files);
    onChange({ cover, photos });
    setMessage(ignored > 0 ? t("directory.editor.ignored", { count: ignored }) : "");
  };

  return (
    <div
      ref={ref}
      className={open ? `${styles.colorwayItem} ${styles.colorwayItemOpen}` : styles.colorwayItem}
    >
      <div className={styles.colorwayRow}>
        <label className={styles.swatch} style={{ background: swatchColor(colorway) }}>
          <span className={styles.srOnly}>{t("directory.editor.tint", { name: label })}</span>
          <input
            type="color"
            value={Option.getOrElse(exactColor, () => "#b8afc0")}
            onChange={(event) => onChange({ exactColor: event.target.value })}
          />
        </label>
        <label className={styles.srOnly} htmlFor={`${id}-name`}>
          {t("directory.editor.colorwayName")}
        </label>
        <input
          id={`${id}-name`}
          className={`${styles.rowInput} ${styles.rowName}`}
          placeholder={t("directory.editor.colorwayName")}
          value={colorway.name}
          aria-invalid={invalid && !colorway.name.trim()}
          onChange={(event) => onChange({ name: event.target.value })}
        />
        <label className={styles.srOnly} htmlFor={`${id}-family`}>
          {t("directory.editor.family", { name: label })}
        </label>
        <select
          id={`${id}-family`}
          className={`${styles.rowInput} ${styles.rowFamily}`}
          value={colorway.colorFamily}
          aria-invalid={invalid && !colorway.colorFamily}
          onChange={(event) =>
            onChange({
              colorFamily:
                ColorFamily.literals.find((family) => family === event.target.value) ?? "",
            })
          }
        >
          <option value="">{t("directory.editor.familyPlaceholder")}</option>
          {ColorFamily.literals.map((family) => (
            <option key={family} value={family}>
              {t(`directory.colorFamilies.${family}`)}
            </option>
          ))}
        </select>
        <span className={styles.rowMore}>
          <Button
            variant="quiet"
            size="sm"
            iconEnd={open ? "moins" : "plus"}
            aria-expanded={open}
            onClick={onToggle}
          >
            {open
              ? t("directory.editor.hide")
              : extras
                ? t("directory.editor.detailsWith", { extras })
                : t("directory.editor.details")}
          </Button>
        </span>
        <span className={styles.rowRemove}>
          <Button
            variant="quiet"
            size="sm"
            icon="fermer"
            aria-label={t("directory.editor.removeColorway", { name: label })}
            onClick={onRemove}
          />
        </span>
      </div>

      {open && (
        <div className={`${styles.colorwayDetail} ${styles.reveal}`}>
          <Field
            className={styles.hexField}
            label={t("directory.form.colorway.exactColor")}
            hint={t("directory.editor.exactColorHint")}
            value={colorway.exactColor}
            error={hexValid ? undefined : t("directory.form.colorway.exactColorInvalid")}
            onChange={(event) => onChange({ exactColor: event.target.value })}
          />
          <fieldset className={styles.fieldset}>
            <legend>
              {t("directory.editor.photos")}{" "}
              <span className={styles.num}>
                ({photoCount}/{MAX_PHOTOS_PER_COLORWAY})
              </span>
            </legend>
            <p className={styles.hint}>{t("directory.editor.photosHint")}</p>
            <div className={styles.photosGrid}>
              <div className={`${styles.slot} ${styles.slotCover}`}>
                {colorway.cover ? (
                  <PhotoSlot
                    photo={colorway.cover}
                    alt={t("directory.detail.mainPhoto")}
                    badge={t("directory.editor.main")}
                    removeLabel={t("directory.editor.mainRemove")}
                    onRemove={() => onChange({ cover: undefined })}
                    onReplace={(files) =>
                      onChange({ cover: addPhotos({ photos: [] }, files, 1).cover })
                    }
                  />
                ) : (
                  <DropZone
                    cover
                    multiple
                    title={t("directory.editor.mainAdd")}
                    subtitle={t("directory.editor.mainAddSub")}
                    icon={<CameraIcon size={32} />}
                    onFiles={add}
                  />
                )}
              </div>
              <div className={styles.photoExtras}>
                {colorway.photos.map((photo, index) => (
                  <div key={photo.url} className={styles.slot}>
                    <PhotoSlot
                      photo={photo}
                      alt={t("directory.editor.photoAlt", { number: index + 2 })}
                      removeLabel={t("directory.editor.photoRemoveN", { number: index + 2 })}
                      onRemove={() =>
                        onChange({ photos: colorway.photos.filter((other) => other !== photo) })
                      }
                    />
                  </div>
                ))}
                {slotsLeft > 0 ? (
                  <DropZone
                    multiple
                    title={t("directory.editor.photoMore")}
                    subtitle={t("directory.editor.slotsLeft", { count: slotsLeft })}
                    icon={<Icon name="plus" size={22} />}
                    onFiles={add}
                  />
                ) : (
                  <div className={`${styles.drop} ${styles.dropFull}`}>
                    <span className={styles.dropTitle}>{t("directory.editor.full")}</span>
                    <span className={styles.dropSub}>{t("directory.editor.fullSub")}</span>
                  </div>
                )}
              </div>
            </div>
            {message && <output className={styles.photoMessage}>{message}</output>}
          </fieldset>
          <Field
            multiline
            label={t("directory.editor.colorwayNotes")}
            hint={t("directory.editor.colorwayNotesHint")}
            value={colorway.notes}
            onChange={(event) => onChange({ notes: event.target.value })}
          />
        </div>
      )}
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

const DropZone = ({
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
  /** Offers « Remplacer » when given. */
  onReplace?: (files: ReadonlyArray<File>) => void;
}

const PhotoSlot = ({ photo, alt, badge, removeLabel, onRemove, onReplace }: PhotoSlotProps) => {
  const { t } = useTranslation();
  const picker = useFilePicker(false, onReplace ?? (() => undefined));
  return (
    <>
      <div className={styles.slotFrame}>
        <img src={photo.url} alt={alt} />
        {badge && <span className={styles.slotBadge}>{badge}</span>}
      </div>
      <div className={styles.slotActions}>
        {onReplace && (
          <Button size="sm" onClick={picker.open}>
            {t("directory.editor.replace")}
          </Button>
        )}
        <Button
          variant="quiet"
          size="sm"
          icon="fermer"
          aria-label={removeLabel}
          onClick={onRemove}
        />
      </div>
      {onReplace && picker.input}
    </>
  );
};
