import { YarnWeight as Weight } from "@woolywonders/core";
import { useTranslation } from "react-i18next";

import styles from "./yarn-weight.module.css";

/** A yarn weight as a strand of its thickness, its number and its name: « 4 · Moyen ». */
export const YarnWeight = ({ weight }: { weight: typeof Weight.Type }) => {
  const { t } = useTranslation();
  const number = Weight.literals.indexOf(weight);
  const name = t(`directory.weights.${weight}`);
  return (
    <span className={styles.weight} title={t("directory.weightTitle", { number, name })}>
      <svg viewBox="0 0 40 16" width="40" height="16" aria-hidden="true">
        <path
          d="M3 8 q4.25 -5 8.5 0 t8.5 0 t8.5 0 t8.5 0"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          style={{ strokeWidth: `var(--strand-${number})` }}
        />
      </svg>
      <span>
        <b>{number}</b> · {name}
      </span>
    </span>
  );
};
