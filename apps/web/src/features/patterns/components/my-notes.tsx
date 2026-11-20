import type { PatternId } from "@woolywonders/core";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MAX_NOTES_LENGTH } from "@woolywonders/core";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Field } from "#/components/field.tsx";
import { myNotesQueryOptions, saveMyNotes } from "#/features/patterns/hooks/use-pattern.ts";

/**
 * My notes on a Pattern, the same from the Pattern and from every Project using it. Saved when
 * the field is left: there is no button to reach for with a hook in hand.
 */
export const MyNotes = ({ patternId }: { patternId: PatternId }) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { queryKey } = myNotesQueryOptions(patternId);
  const { data: saved, isError } = useQuery(myNotesQueryOptions(patternId));
  // What is being typed; undefined while the field shows what is saved.
  const [draft, setDraft] = useState<string>();
  const save = useMutation({
    mutationFn: saveMyNotes,
    onSuccess: (notes, sent) => {
      queryClient.setQueryData(queryKey, notes);
      setDraft((current) => (current === sent.notes ? undefined : current));
    },
  });
  const dirty = draft !== undefined && draft !== saved;

  // Leaving the screen without leaving the field (the browser's Back) saves too.
  const unsaved = useRef<string>(undefined);
  useEffect(() => {
    unsaved.current = dirty ? draft : undefined;
  });
  useEffect(
    () => () => {
      const notes = unsaved.current;
      if (notes === undefined) return;
      void saveMyNotes({ id: patternId, notes }).then(
        (kept) => queryClient.setQueryData(myNotesQueryOptions(patternId).queryKey, kept),
        () => {},
      );
    },
    [patternId, queryClient],
  );

  return (
    <Field
      multiline
      label={t("patterns.myNotes.label")}
      hint={
        save.isPending
          ? t("patterns.editor.saving")
          : save.isSuccess && !dirty
            ? t("patterns.myNotes.saved")
            : t("patterns.myNotes.hint")
      }
      error={
        isError
          ? t("patterns.myNotes.loadError")
          : save.isError
            ? t("patterns.myNotes.saveError")
            : undefined
      }
      maxLength={MAX_NOTES_LENGTH}
      disabled={saved === undefined}
      value={draft ?? saved ?? ""}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => dirty && save.mutate({ id: patternId, notes: draft })}
    />
  );
};
