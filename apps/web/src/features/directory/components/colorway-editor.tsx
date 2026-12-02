import type { ColorwayId, YarnListItem } from "@woolywonders/core";

import { useSuspenseQuery } from "@tanstack/react-query";
import { ColorFamily } from "@woolywonders/core";
import { Option } from "effect";
import { Suspense, useState } from "react";
import { useTranslation } from "react-i18next";

import type { ColorwayDraft } from "#/features/directory/lib/yarn-draft.ts";

import { Button } from "#/components/button.tsx";
import { Field } from "#/components/field.tsx";
import { Icon } from "#/components/icon.tsx";
import { colorwaysQueryOptions, useYarnMutations } from "#/features/directory/hooks/use-yarn.ts";
import {
  addPhotos,
  canReorderPhotos,
  exactColorOf,
  MAX_PHOTOS_PER_COLORWAY,
  movePhoto,
  newColorwayDraft,
  swatchColor,
  toSaveInput,
  yarnDraftOf,
} from "#/features/directory/lib/yarn-draft.ts";

import type { Outcome } from "./yarn-form.tsx";

import styles from "./directory.module.css";
import { ColorPicker, DropZone, errorKey, FormSection, PhotoSlot } from "./yarn-form.tsx";

type Item = typeof YarnListItem.Type;

interface ColorwayEditorProps {
  item: Item;
  /** The colorway to edit; none adds one to the yarn. */
  colorwayId?: ColorwayId | undefined;
  /** Its skeins, deleted with it. */
  stock?: number;
  onClose: (outcome?: Outcome) => void;
}

/** One colorway's form, in place of its sheet under the swatches. */
export const ColorwayEditor = (props: ColorwayEditorProps) => {
  const { t } = useTranslation();
  return (
    <div className={`${styles.detail} ${styles.detailEdit} ${styles.reveal}`}>
      <Suspense fallback={<output className={styles.hint}>{t("directory.loading")}</output>}>
        <LoadedColorwayEditor {...props} />
      </Suspense>
    </div>
  );
};

// ponytail: saves through the whole yarn's form, so one colorway's edit
// resends its siblings; a per-colorway endpoint with photos if that gets slow.
const LoadedColorwayEditor = ({ item, colorwayId, stock = 0, onClose }: ColorwayEditorProps) => {
  const { t, i18n } = useTranslation();
  const fiberNames = t("directory.fibers", { returnObjects: true });
  const { data: colorways } = useSuspenseQuery(colorwaysQueryOptions(item.yarn.id));
  const { saveForm } = useYarnMutations();
  const [yarn] = useState(() =>
    yarnDraftOf(item, colorways.items, fiberNames, i18n.resolvedLanguage),
  );
  const [draft, setDraft] = useState<ColorwayDraft>(
    () => yarn.colorways.find((colorway) => colorway.id === colorwayId) ?? newColorwayDraft(),
  );
  const [invalid, setInvalid] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [message, setMessage] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const isNew = !draft.id;
  const name = draft.name.trim() || t("directory.editor.thisColorway");
  const exactColor = exactColorOf(draft.exactColor);
  const photoCount = (draft.cover ? 1 : 0) + draft.photos.length;
  const slotsLeft = MAX_PHOTOS_PER_COLORWAY - 1 - draft.photos.length;
  const canReorder = canReorderPhotos(draft);

  const patch = (changes: Partial<ColorwayDraft>) => {
    setDraft((current) => ({ ...current, ...changes }));
    setConfirmDelete(false);
  };
  const add = (files: ReadonlyArray<File>) => {
    const { cover, photos, ignored } = addPhotos(draft, files);
    patch({ cover, photos });
    setMessage(ignored > 0 ? t("directory.editor.ignored", { count: ignored }) : "");
  };

  const save = (next: ReadonlyArray<ColorwayDraft>, done: Outcome) => {
    setFailure(undefined);
    const input = toSaveInput({ ...yarn, colorways: next }, fiberNames);
    if (input._tag === "Invalid") {
      if (input.errors.includes("colorwaysIncomplete")) setInvalid(true);
      else setFailure(t("directory.colorwayEditor.yarnInvalid"));
      return;
    }
    saveForm.mutate(
      { id: item.yarn.id, ...input },
      {
        onSuccess: ({ photoError }) =>
          onClose(
            photoError
              ? {
                  message: t("directory.photoFailed", {
                    name: draft.name.trim(),
                    reason: t(`errors.${errorKey(photoError)}`),
                  }),
                  error: true,
                }
              : done,
          ),
        onError: (cause) => setFailure(t(`errors.${errorKey(cause)}`)),
      },
    );
  };

  const submit = () =>
    save(
      isNew
        ? [...yarn.colorways, draft]
        : yarn.colorways.map((colorway) => (colorway.key === draft.key ? draft : colorway)),
      { message: t("directory.saved", { name: draft.name.trim() }) },
    );

  const remove = () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    save(
      yarn.colorways.filter((colorway) => colorway.key !== draft.key),
      { message: t("directory.deleted", { name: draft.name }) },
    );
  };

  const title = isNew
    ? t("directory.colorwayEditor.newTitle", { yarn: item.yarn.name })
    : t("directory.editor.editTitle", { name: draft.name });

  return (
    <form
      className={styles.colorwayForm}
      aria-label={title}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className={styles.colorwayFormHead}>
        <label
          className={`${styles.swatch} ${styles.formSwatch}`}
          style={{ background: swatchColor(draft) }}
        >
          <span className={styles.srOnly}>{t("directory.editor.tint", { name })}</span>
          <input
            type="color"
            value={Option.getOrElse(exactColor, () => "#b8afc0")}
            onChange={(event) => patch({ exactColor: event.target.value })}
          />
        </label>
        <h4 className={styles.detailName}>{title}</h4>
      </div>

      <div className={styles.colorwayFormFields}>
        <Field
          label={t("directory.editor.colorwayName")}
          value={draft.name}
          error={
            invalid && !draft.name.trim() ? t("directory.colorwayEditor.nameRequired") : undefined
          }
          onChange={(event) => patch({ name: event.target.value })}
        />
        <Field
          label={t("directory.colorwayEditor.family")}
          value={draft.colorFamily}
          error={
            invalid && !draft.colorFamily ? t("directory.colorwayEditor.familyRequired") : undefined
          }
          onChange={(event) =>
            patch({
              colorFamily:
                ColorFamily.literals.find((family) => family === event.target.value) ?? "",
            })
          }
          render={
            <select>
              <option value="">{t("directory.editor.familyPlaceholder")}</option>
              {ColorFamily.literals.map((family) => (
                <option key={family} value={family}>
                  {t(`directory.colorFamilies.${family}`)}
                </option>
              ))}
            </select>
          }
        />
        <ColorPicker
          value={draft.exactColor}
          fallback={swatchColor({ ...draft, exactColor: "" })}
          onChange={(hex) => patch({ exactColor: hex })}
        />
      </div>

      <FormSection
        title={
          <>
            {t("directory.editor.photos")}{" "}
            <span className={styles.num}>
              ({photoCount}/{MAX_PHOTOS_PER_COLORWAY})
            </span>
          </>
        }
        hint={t("directory.editor.photosHint")}
      >
        <div className={styles.photosGrid}>
          <div className={`${styles.slot} ${styles.slotCover}`}>
            {draft.cover ? (
              <PhotoSlot
                photo={draft.cover}
                alt={t("directory.detail.mainPhoto")}
                badge={t("directory.editor.main")}
                removeLabel={t("directory.editor.mainRemove")}
                onRemove={() => patch({ cover: undefined })}
                onReplace={(files) => patch({ cover: addPhotos({ photos: [] }, files, 1).cover })}
              />
            ) : (
              <DropZone
                cover
                multiple
                title={t("directory.editor.mainAdd")}
                subtitle={t("directory.editor.mainAddSub")}
                icon={<Icon name="camera" size={32} />}
                onFiles={add}
              />
            )}
          </div>
          <div className={styles.photoExtras}>
            {draft.photos.map((photo, index) => (
              <div key={photo.url} className={styles.slot}>
                <PhotoSlot
                  photo={photo}
                  alt={t("directory.editor.photoAlt", { number: index + 2 })}
                  removeLabel={t("directory.editor.photoRemoveN", { number: index + 2 })}
                  onRemove={() =>
                    patch({ photos: draft.photos.filter((other) => other !== photo) })
                  }
                  move={
                    canReorder
                      ? {
                          number: index + 2,
                          back:
                            index > 0
                              ? () => patch({ photos: movePhoto(draft.photos, index, -1) })
                              : undefined,
                          forward:
                            index < draft.photos.length - 1
                              ? () => patch({ photos: movePhoto(draft.photos, index, 1) })
                              : undefined,
                        }
                      : undefined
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
            ) : null}
          </div>
        </div>
        {message && <output className={styles.photoMessage}>{message}</output>}
      </FormSection>

      <FormSection
        title={t("directory.editor.colorwayNotes")}
        hint={t("directory.editor.colorwayNotesHint")}
      >
        <Field
          multiline
          label={<span className={styles.srOnly}>{t("directory.editor.colorwayNotes")}</span>}
          value={draft.notes}
          onChange={(event) => patch({ notes: event.target.value })}
        />
      </FormSection>

      {failure && (
        <div className={styles.alert} role="alert">
          <Icon name="error" size={20} />
          {failure}
        </div>
      )}

      <div className={styles.editFoot}>
        {!isNew && (
          <div className={styles.editFootStart}>
            <Button
              variant={confirmDelete ? "danger" : "quiet"}
              size="sm"
              disabled={saveForm.isPending}
              onClick={remove}
            >
              {confirmDelete
                ? t("directory.editor.deleteConfirm")
                : t("directory.colorwayEditor.delete")}
            </Button>
            {confirmDelete && (
              <span>
                {stock > 0
                  ? t("directory.colorwayEditor.deleteWarningStock", { count: stock })
                  : t("directory.colorwayEditor.deleteWarning")}
              </span>
            )}
          </div>
        )}
        <div className={styles.editFootEnd}>
          <Button variant="quiet" disabled={saveForm.isPending} onClick={() => onClose()}>
            {t("directory.form.cancel")}
          </Button>
          <Button variant="primary" icon="check" type="submit" disabled={saveForm.isPending}>
            {t("directory.form.save")}
          </Button>
        </div>
      </div>
    </form>
  );
};
