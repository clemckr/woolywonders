import type { ReactNode } from "react";

import { Combobox } from "@base-ui/react/combobox";
import { Select as BaseSelect } from "@base-ui/react/select";
import { Array } from "effect";
import { useTranslation } from "react-i18next";

import { Icon } from "#/components/icon.tsx";

import styles from "./select.module.css";

export interface SelectOption<V extends string> {
  /** `null` is the “none” choice, e.g. “No color”. */
  value: V | null;
  label: string;
  /** Drawn before the label, in the list and in the field: a swatch, a strand, an icon. */
  lead?: ReactNode;
  /** A second line, in the list only: what picking it means. */
  description?: ReactNode;
  /** Options sharing a group are listed under its name, in order of first appearance. */
  group?: string;
}

export interface SelectProps<V extends string> {
  options: ReadonlyArray<SelectOption<V>>;
  value: V | null;
  onValueChange: (value: V | null) => void;
  /** Shown while nothing is picked and there is no `null` option. */
  placeholder?: string;
  /** `sm` sits in rows of 44px inputs. */
  size?: "md" | "sm";
  disabled?: boolean;
  /** Typed into to filter the options: for long lists. */
  searchable?: boolean;
  className?: string;
  "aria-label"?: string;
}

/**
 * Every choice-from-a-list in the app. The options carry what makes them readable
 * (a swatch, a strand, a description); the field, list, keyboard and states are shared.
 * Inside a `Field` (its `control`), it takes the Field's label, error and disabled state.
 */
export const Select = <V extends string>(props: SelectProps<V>) =>
  props.searchable ? <SearchSelect {...props} /> : <ListSelect {...props} />;

const classes = (...names: ReadonlyArray<string | false | undefined>) =>
  names.filter(Boolean).join(" ");

const ListSelect = <V extends string>({
  options,
  value,
  onValueChange,
  placeholder,
  size = "md",
  disabled,
  className,
  "aria-label": ariaLabel,
}: SelectProps<V>) => {
  const selected = options.find((option) => option.value === value);
  const groups = Object.entries(Array.groupBy(options, (option) => option.group ?? ""));

  return (
    <BaseSelect.Root<V | null>
      items={options.map((option) => ({ value: option.value, label: option.label }))}
      value={value}
      onValueChange={(next) => onValueChange(next)}
      disabled={disabled}
    >
      <BaseSelect.Trigger
        className={classes(styles.trigger, size === "sm" && styles.sm, className)}
        aria-label={ariaLabel}
      >
        <BaseSelect.Value className={styles.value} placeholder={placeholder}>
          {() =>
            selected ? (
              <>
                {selected.lead}
                <span className={styles.label}>{selected.label}</span>
              </>
            ) : (
              <span className={styles.label}>{placeholder}</span>
            )
          }
        </BaseSelect.Value>
        <BaseSelect.Icon className={styles.chevron}>
          <Icon name="chevron-down" size={20} />
        </BaseSelect.Icon>
      </BaseSelect.Trigger>
      <BaseSelect.Portal>
        <BaseSelect.Positioner
          className={styles.positioner}
          sideOffset={6}
          alignItemWithTrigger={false}
        >
          <BaseSelect.Popup className={styles.popup}>
            <BaseSelect.List className={styles.list}>
              {groups.map(([group, members]) =>
                group ? (
                  <BaseSelect.Group key={group} className={styles.group}>
                    <BaseSelect.GroupLabel className={styles.groupLabel}>
                      {group}
                    </BaseSelect.GroupLabel>
                    {members.map(renderItem)}
                  </BaseSelect.Group>
                ) : (
                  members.map(renderItem)
                ),
              )}
            </BaseSelect.List>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
};

const renderItem = <V extends string>(option: SelectOption<V>) => (
  <BaseSelect.Item key={option.value ?? ""} value={option.value} className={styles.item}>
    {option.lead}
    <span className={styles.text}>
      <BaseSelect.ItemText className={styles.label}>{option.label}</BaseSelect.ItemText>
      {option.description && <span className={styles.description}>{option.description}</span>}
    </span>
    <BaseSelect.ItemIndicator className={styles.check}>
      <Icon name="check" size={18} />
    </BaseSelect.ItemIndicator>
  </BaseSelect.Item>
);

/** The same field and list, with the label typed into to filter the options. */
const SearchSelect = <V extends string>({
  options,
  value,
  onValueChange,
  placeholder,
  size = "md",
  disabled,
  className,
  "aria-label": ariaLabel,
}: SelectProps<V>) => {
  const { t } = useTranslation();
  const selected = options.find((option) => option.value === value) ?? null;
  const groups = Object.entries(Array.groupBy(options, (option) => option.group ?? "")).map(
    ([label, items]) => ({ label, items }),
  );

  return (
    <Combobox.Root<SelectOption<V>>
      items={groups}
      value={selected}
      onValueChange={(next) => onValueChange(next?.value ?? null)}
      // The “none” choice reads as an empty field, its label as the placeholder.
      itemToStringLabel={(option) => (option.value === null ? "" : option.label)}
      isItemEqualToValue={(item, current) => item.value === current.value}
      autoHighlight
      disabled={disabled}
    >
      <Combobox.InputGroup
        className={classes(styles.trigger, styles.search, size === "sm" && styles.sm, className)}
      >
        {selected?.lead}
        <Combobox.Input
          className={styles.input}
          placeholder={placeholder ?? options.find((option) => option.value === null)?.label}
          aria-label={ariaLabel}
          // Typing replaces the current pick rather than adding to it.
          onFocus={(event) => event.currentTarget.select()}
        />
        <Combobox.Trigger className={styles.chevron} tabIndex={-1}>
          <Icon name="chevron-down" size={20} />
        </Combobox.Trigger>
      </Combobox.InputGroup>
      <Combobox.Portal>
        <Combobox.Positioner className={styles.positioner} sideOffset={6}>
          <Combobox.Popup className={styles.popup}>
            <Combobox.Empty className={styles.empty}>{t("ui.select.noMatch")}</Combobox.Empty>
            <Combobox.List className={styles.list}>
              {(group: { label: string; items: ReadonlyArray<SelectOption<V>> }) => (
                <Combobox.Group
                  key={group.label}
                  items={[...group.items]}
                  className={group.label ? styles.group : undefined}
                >
                  {group.label && (
                    <Combobox.GroupLabel className={styles.groupLabel}>
                      {group.label}
                    </Combobox.GroupLabel>
                  )}
                  <Combobox.Collection>
                    {(option: SelectOption<V>) => (
                      <Combobox.Item
                        key={option.value ?? ""}
                        value={option}
                        className={styles.item}
                      >
                        {option.lead}
                        <span className={styles.text}>
                          <span className={styles.label}>{option.label}</span>
                          {option.description && (
                            <span className={styles.description}>{option.description}</span>
                          )}
                        </span>
                        <Combobox.ItemIndicator className={styles.check}>
                          <Icon name="check" size={18} />
                        </Combobox.ItemIndicator>
                      </Combobox.Item>
                    )}
                  </Combobox.Collection>
                </Combobox.Group>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
};

/** A round color sample for an option's `lead`: a photo, a color, or a dashed ring for “none”. */
export const SelectSwatch = ({
  color,
  src,
}: {
  color?: string | undefined;
  src?: string | undefined;
}) =>
  src ? (
    <img className={styles.swatch} src={src} alt="" />
  ) : (
    <span
      className={color ? styles.swatch : `${styles.swatch} ${styles.none}`}
      style={color ? { background: color } : undefined}
      aria-hidden="true"
    />
  );
