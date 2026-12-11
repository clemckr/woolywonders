import { ColorFamily, YarnWeight } from "@woolywonders/core";
import { useTranslation } from "react-i18next";

import type { SelectOption } from "#/components/select.tsx";

import { SelectSwatch } from "#/components/select.tsx";
import { Strand } from "#/components/yarn-weight.tsx";
import { colorFamilyColors } from "#/features/directory/lib/form-values.ts";

type Weight = typeof YarnWeight.Type;
type Family = typeof ColorFamily.Type;

/** Each yarn weight with a strand of its thickness: “4 · Medium”. */
export const useWeightOptions = (): ReadonlyArray<SelectOption<Weight>> => {
  const { t } = useTranslation();
  return YarnWeight.literals.map((weight, number) => ({
    value: weight,
    label: `${number} · ${t(`directory.weights.${weight}`)}`,
    lead: <Strand number={number} />,
  }));
};

/** Each color family with its swatch; first a “none” choice when `none` labels it. */
export const useColorFamilyOptions = (none?: string): ReadonlyArray<SelectOption<Family>> => {
  const { t } = useTranslation();
  return [
    ...(none === undefined ? [] : [{ value: null, label: none, lead: <SelectSwatch /> }]),
    ...ColorFamily.literals.map((family) => ({
      value: family,
      label: t(`directory.colorFamilies.${family}`),
      lead: <SelectSwatch color={colorFamilyColors[family]} />,
    })),
  ];
};
