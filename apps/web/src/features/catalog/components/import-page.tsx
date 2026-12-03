import type { CatalogColorwayId, CatalogId, CatalogYarnId } from "@woolywonders/core";
import type { ReactNode } from "react";

import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Link, useBlocker, useNavigate } from "@tanstack/react-router";
import { ColorFamily } from "@woolywonders/core";
import { Option, Predicate } from "effect";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import type { Pick } from "#/features/catalog/hooks/use-catalog.ts";

import { Button } from "#/components/button.tsx";
import { EmptyState } from "#/components/empty-state.tsx";
import { Icon } from "#/components/icon.tsx";
import { Mascot } from "#/components/mascot.tsx";
import { Progress } from "#/components/progress.tsx";
import { Tag } from "#/components/tag.tsx";
import { YarnWeight } from "#/components/yarn-weight.tsx";
import {
  catalogColorwaysQueryOptions,
  catalogsQueryOptions,
  catalogYarnsQueryOptions,
  groupByYarn,
  useImportPicks,
  useImportSelection,
} from "#/features/catalog/hooks/use-catalog.ts";
import { colorFamilyColors } from "#/features/directory/lib/form-values.ts";

import styles from "./import.module.css";

export interface ImportSearch {
  step?: 1 | 2 | 3 | 4 | undefined;
  catalog?: CatalogId | undefined;
  yarn?: CatalogYarnId | undefined;
}

const IMPORT_ERRORS = [
  "YarnLimitReached",
  "ColorwayLimitReached",
  "BrandLimitReached",
  "CatalogYarnNotFound",
] as const;

type Selection = ReturnType<typeof useImportSelection>;

// Accent- and case-insensitive; same length as the input for precomposed text.
const fold = (text: string) => text.normalize("NFD").replaceAll(/\p{M}/gu, "").toLocaleLowerCase();

const matches = (text: string, query: string) => fold(text).includes(fold(query.trim()));

const Highlight = ({ text, query }: { text: string; query: string }) => {
  const q = fold(query.trim());
  const at = q ? fold(text).indexOf(q) : -1;
  if (at < 0 || fold(text).length !== text.length) return text;
  // One element, so a grid or flex parent lays the name out as one item.
  return (
    <span>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + q.length)}</mark>
      {text.slice(at + q.length)}
    </span>
  );
};

const shade = (chip: { colorFamily: typeof ColorFamily.Type; exactColor: string | null }) =>
  chip.exactColor ?? colorFamilyColors[chip.colorFamily];

// The colorway's cover photo, or its color when it has none.
const Swatch = ({
  color,
  photo,
  className,
}: {
  color: string;
  photo?: string | null;
  className?: string;
}) => (
  <span className={className ?? styles.swatch} style={{ background: color }} aria-hidden="true">
    {photo && <img src={photo} alt="" loading="lazy" />}
  </span>
);

const Strip = ({ colors }: { colors: ReadonlyArray<string> }) => (
  <span className={styles.strip} aria-hidden="true">
    {colors.map((color, index) => (
      // Chips have no id and may repeat.
      // oxlint-disable-next-line react/no-array-index-key
      <i key={index} style={{ background: color }} />
    ))}
  </span>
);

const NoResults = ({ query, onClear }: { query: string; onClear: () => void }) => {
  const { t } = useTranslation();
  return (
    <div className={styles.empty}>
      <p className={styles.emptyTitle}>{t("catalog.noResults", { query })}</p>
      <p>{t("catalog.noResultsTip")}</p>
      <Button onClick={onClear}>{t("catalog.clearSearch")}</Button>
    </div>
  );
};

const Skeleton = () => (
  <div className={styles.skeleton} aria-hidden="true">
    {[0, 1, 2, 3, 4].map((row) => (
      <span key={row} />
    ))}
  </div>
);

const SearchBox = ({
  id,
  label,
  value,
  onChange,
  onEnter,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  onEnter?: () => void;
}) => (
  <div className={styles.search}>
    <label className={styles.srOnly} htmlFor={id}>
      {label}
    </label>
    <Icon name="search" size={20} />
    <input
      id={id}
      type="search"
      autoComplete="off"
      placeholder={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") onEnter?.();
      }}
    />
  </div>
);

const Panel = ({
  titleId,
  title,
  meta,
  children,
}: {
  titleId: string;
  title: string;
  meta?: ReactNode;
  children: ReactNode;
}) => (
  <section className={styles.panel}>
    <header className={styles.panelHead}>
      <h2 id={titleId} className={styles.panelTitle} tabIndex={-1}>
        {title}
      </h2>
      {meta && <p className={styles.panelMeta}>{meta}</p>}
    </header>
    {children}
  </section>
);

/** Yarn › Directory › Import: catalog, yarn, colorways, then review, the selection kept across steps. */
export const ImportPage = ({ search }: { search: ImportSearch }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const titleId = useId();
  const searchId = useId();
  const selection = useImportSelection();
  const runImport = useImportPicks();
  const [importing, setImporting] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [imported, setImported] = useState<number>();

  const step = search.step ?? 1;
  const { data: catalogs } = useSuspenseQuery(catalogsQueryOptions);
  const catalog = catalogs.items.find((item) => item.catalog.id === search.catalog)?.catalog;
  const yarnsQuery = useQuery(catalogYarnsQueryOptions(catalog?.id));
  const yarn = yarnsQuery.data?.items.find((item) => item.yarn.id === search.yarn)?.yarn;

  const go = (next: ImportSearch) => void navigate({ to: "/directory/import", search: next });

  // The URL is the history; a step whose pick is gone starts over.
  useEffect(() => {
    if ((step >= 2 && step < 4 && !catalog) || (step === 3 && yarnsQuery.isSuccess && !yarn))
      void navigate({ to: "/directory/import", search: {}, replace: true });
  }, [step, catalog, yarn, yarnsQuery.isSuccess, navigate]);

  useEffect(() => {
    document.getElementById(step === 1 ? searchId : titleId)?.focus();
    window.scrollTo(0, 0);
  }, [step, searchId, titleId]);

  useBlocker({
    shouldBlockFn: ({ current, next }) =>
      current.routeId !== next.routeId &&
      selection.picks.length > 0 &&
      imported === undefined &&
      !window.confirm(t("catalog.leave")),
    enableBeforeUnload: () => selection.picks.length > 0 && imported === undefined,
  });

  const submit = async () => {
    setImporting(true);
    setFailure(undefined);
    const { done, failure: error } = await runImport(selection.picks);
    setImporting(false);
    selection.remove(done);
    if (error === undefined) {
      selection.forgetVisits();
      return setImported(done.size);
    }
    const tag = IMPORT_ERRORS.find((known) => Predicate.isTagged(error, known));
    setFailure(tag ? t(`errors.${tag}`) : t("catalog.importFailed"));
  };

  const names = [
    catalog?.name,
    yarn?.name,
    selection.picks.length > 0 && t("catalog.colorwayCount", { count: selection.picks.length }),
  ];
  const steps = [1, 2, 3, 4] as const;
  const stepName = (n: (typeof steps)[number]) => t(`catalog.steps.${n}`);
  // Earlier steps keep the later picks in the URL, so the user can come back to them.
  const stepSearch = (n: (typeof steps)[number]): ImportSearch => ({
    step: n,
    ...(catalog && { catalog: catalog.id }),
    ...(yarn && { yarn: yarn.id }),
  });
  const reachable = (n: (typeof steps)[number]) =>
    n === 1 ||
    (n === 2 && catalog !== undefined) ||
    (n === 3 && yarn !== undefined) ||
    // From step 3, only the Review button goes on: it commits the checked colorways.
    (n === 4 && step !== 3 && selection.picks.length > 0);

  if (imported !== undefined)
    return (
      <div className={styles.page}>
        <div className={`${styles.panel} ${styles.done}`}>
          <Mascot mood="joy" size={112} label={t("catalog.doneMascot")} />
          <h2 className={styles.panelTitle}>{t("catalog.done", { count: imported })}</h2>
          <p className={styles.muted}>{t("catalog.doneText")}</p>
          <div className={styles.doneActions}>
            <Button variant="primary" render={<Link to="/directory" />} nativeButton={false}>
              {t("catalog.viewDirectory")}
            </Button>
            <Button
              onClick={() => {
                setImported(undefined);
                go({});
              }}
            >
              {t("catalog.importMore")}
            </Button>
          </div>
        </div>
      </div>
    );

  return (
    <div className={styles.page}>
      <header className={styles.top}>
        <Link to="/directory" className={styles.backLink}>
          <Icon name="chevron-left" size={20} />
          {t("catalog.backToDirectory")}
        </Link>
      </header>

      <nav className={styles.steps} aria-label={t("catalog.stepsLabel")}>
        <ol>
          {steps.map((n) => {
            const state = n < step ? "done" : n === step ? "current" : "todo";
            const body = (
              <>
                <span className={styles.stepNo}>
                  {state === "done" ? <Icon name="check" size={16} /> : n}
                </span>
                <span className={styles.stepText}>
                  <span className={styles.stepName}>{stepName(n)}</span>
                  {n < 4 && n !== step && reachable(n) && names[n - 1] && (
                    <span className={styles.stepVal}>{names[n - 1]}</span>
                  )}
                </span>
              </>
            );
            return (
              <li key={n}>
                {state !== "current" && reachable(n) ? (
                  <Link
                    className={styles.step}
                    data-state={state}
                    to="/directory/import"
                    search={stepSearch(n)}
                  >
                    {body}
                  </Link>
                ) : (
                  <span
                    className={styles.step}
                    data-state={state}
                    aria-current={state === "current" ? "step" : undefined}
                  >
                    {body}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
        <p className={styles.stepsMobile}>
          <b>{t("catalog.stepOf", { step, name: stepName(step) })}</b>
          {step > 1 && step < 4 && <span>{names[step - 2]}</span>}
        </p>
        <Progress tone="laines" value={(step - 0.5) / 4} />
      </nav>

      {step === 1 && (
        <CatalogStep
          titleId={titleId}
          searchId={searchId}
          count={selection.picks.length}
          onReview={() => go(stepSearch(4))}
          onPick={(id) => go(id === catalog?.id ? stepSearch(2) : { step: 2, catalog: id })}
        />
      )}
      {step === 2 && catalog && (
        <YarnStep
          titleId={titleId}
          searchId={searchId}
          catalogId={catalog.id}
          catalogName={catalog.name}
          count={selection.picks.length}
          chosen={groupByYarn(selection.picks)}
          onPick={(id) => go({ step: 3, catalog: catalog.id, yarn: id })}
          onReview={() => go(stepSearch(4))}
        />
      )}
      {step === 3 && catalog && yarn && (
        <ColorwayStep
          key={yarn.id}
          titleId={titleId}
          searchId={searchId}
          catalogId={catalog.id}
          catalogName={catalog.name}
          yarnId={yarn.id}
          yarnName={yarn.name}
          selection={selection}
          onAddYarn={() => go(stepSearch(2))}
          onReview={() => go(stepSearch(4))}
        />
      )}
      {step === 4 && (
        <ReviewStep
          titleId={titleId}
          selection={selection}
          importing={importing}
          failure={failure}
          onBack={() => go(catalog && yarn ? stepSearch(3) : {})}
          onEdit={(pick) => go({ step: 3, catalog: pick.catalogId, yarn: pick.yarnId })}
          onSubmit={() => void submit()}
        />
      )}
    </div>
  );
};

const CatalogStep = ({
  titleId,
  searchId,
  count,
  onPick,
  onReview,
}: {
  titleId: string;
  searchId: string;
  count: number;
  onPick: (id: CatalogId) => void;
  onReview: () => void;
}) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const { data } = useSuspenseQuery(catalogsQueryOptions);
  const rows = data.items.filter(({ catalog }) => matches(catalog.name, query));
  return (
    <Panel titleId={titleId} title={t("catalog.q1")}>
      <SearchBox
        id={searchId}
        label={t("catalog.searchCatalogs")}
        value={query}
        onChange={setQuery}
        onEnter={() => rows[0] && onPick(rows[0].catalog.id)}
      />
      {rows.length === 0 ? (
        <NoResults query={query} onClear={() => setQuery("")} />
      ) : (
        <ul className={styles.rows}>
          {rows.map((item) => (
            <li key={item.catalog.id}>
              <button type="button" className={styles.row} onClick={() => onPick(item.catalog.id)}>
                <span className={styles.rowName}>
                  <Highlight text={item.catalog.name} query={query} />
                  <span className={styles.rowSub}>
                    {t("catalog.yarnCount", { count: item.yarnCount })} ·{" "}
                    {t("catalog.colorwayCount", { count: item.colorwayCount })}
                  </span>
                </span>
                <Strip
                  colors={item.colorChips.map((chip) =>
                    shade({
                      colorFamily: chip.colorFamily,
                      exactColor: Option.getOrNull(chip.exactColor),
                    }),
                  )}
                />
                <Icon name="chevron-right" size={20} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {count > 0 && (
        <Bar count={count}>
          <Button variant="primary" onClick={onReview}>
            {t("catalog.reviewCount", { count })}
          </Button>
        </Bar>
      )}
    </Panel>
  );
};

const YarnStep = ({
  titleId,
  searchId,
  catalogId,
  catalogName,
  count,
  chosen,
  onPick,
  onReview,
}: {
  titleId: string;
  searchId: string;
  catalogId: CatalogId;
  catalogName: string;
  count: number;
  chosen: ReadonlyMap<CatalogYarnId, ReadonlyArray<Pick>>;
  onPick: (id: CatalogYarnId) => void;
  onReview: () => void;
}) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const { data, isPending } = useQuery(catalogYarnsQueryOptions(catalogId));
  const all = data?.items ?? [];
  // Chosen, then the rest, then already imported; the sort is stable, so each group stays alphabetical.
  const rank = (item: (typeof all)[number]) =>
    chosen.has(item.yarn.id) ? 0 : Option.isSome(item.importedYarnId) ? 2 : 1;
  const rows = all
    .filter(({ yarn }) => matches(yarn.name, query))
    .toSorted((a, b) => rank(a) - rank(b));
  return (
    <Panel titleId={titleId} title={t("catalog.q2", { catalog: catalogName })}>
      {all.length > 6 && (
        <SearchBox
          id={searchId}
          label={t("catalog.searchYarns")}
          value={query}
          onChange={setQuery}
          onEnter={() => rows[0] && onPick(rows[0].yarn.id)}
        />
      )}
      {isPending ? (
        <Skeleton />
      ) : rows.length === 0 ? (
        <NoResults query={query} onClear={() => setQuery("")} />
      ) : (
        <ul className={styles.rows}>
          {rows.map((item) => (
            <li key={item.yarn.id}>
              <button
                type="button"
                className={`${styles.row} ${styles.rowYarn}`}
                onClick={() => onPick(item.yarn.id)}
              >
                <Swatch
                  photo={Option.getOrNull(item.yarn.coverPhoto)}
                  color={
                    item.colorChips[0]
                      ? shade({
                          colorFamily: item.colorChips[0].colorFamily,
                          exactColor: Option.getOrNull(item.colorChips[0].exactColor),
                        })
                      : "var(--surface-sunken)"
                  }
                />
                <span className={styles.rowName}>
                  <Highlight text={item.yarn.name} query={query} />
                  <span className={styles.rowSub}>
                    <YarnWeight weight={item.yarn.weight} />
                  </span>
                </span>
                <span className={styles.rowEnd}>
                  <Strip
                    colors={item.colorChips.map((chip) =>
                      shade({
                        colorFamily: chip.colorFamily,
                        exactColor: Option.getOrNull(chip.exactColor),
                      }),
                    )}
                  />
                  {chosen.has(item.yarn.id) ? (
                    <Tag tone="success">
                      {t("catalog.chosenCount", { count: chosen.get(item.yarn.id)?.length })}
                    </Tag>
                  ) : Option.isSome(item.importedYarnId) ? (
                    <Tag tone="success">{t("catalog.alreadyImported")}</Tag>
                  ) : (
                    <span>{t("catalog.colorwayCount", { count: item.colorwayCount })}</span>
                  )}
                </span>
                <Icon name="chevron-right" size={20} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {count > 0 && (
        <Bar count={count}>
          <Button variant="primary" onClick={onReview}>
            {t("catalog.reviewCount", { count })}
          </Button>
        </Bar>
      )}
    </Panel>
  );
};

const Bar = ({ count, children }: { count: number; children: ReactNode }) => {
  const { t } = useTranslation();
  return (
    <div className={styles.bar}>
      <div className={styles.barSel} aria-live="polite">
        {count > 0 ? (
          <>
            <b>{count}</b> {t("catalog.chosen", { count })}
          </>
        ) : (
          <span>{t("catalog.noneSelected")}</span>
        )}
      </div>
      {children}
    </div>
  );
};

const ColorwayStep = ({
  titleId,
  searchId,
  catalogId,
  catalogName,
  yarnId,
  yarnName,
  selection,
  onAddYarn,
  onReview,
}: {
  titleId: string;
  searchId: string;
  catalogId: CatalogId;
  catalogName: string;
  yarnId: CatalogYarnId;
  yarnName: string;
  selection: Selection;
  onAddYarn: () => void;
  onReview: () => void;
}) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [families, setFamilies] = useState<ReadonlyArray<typeof ColorFamily.Type>>([]);
  const last = useRef<number>(undefined);
  const { data, isPending } = useQuery(catalogColorwaysQueryOptions(yarnId));

  const all = data ?? [];
  const shown = all.filter(
    ({ colorway }) =>
      matches(colorway.name, query) &&
      (families.length === 0 || families.includes(colorway.colorFamily)),
  );
  // A draft until Review or Add another yarn commits it. A yarn opened for the
  // first time starts fully checked; the user unchecks what they don't want.
  const [draft, setDraft] = useState<ReadonlySet<CatalogColorwayId>>();
  const checked =
    draft ??
    new Set(
      selection.seen.includes(yarnId)
        ? selection.picks.filter((pick) => pick.yarnId === yarnId).map(({ id }) => id)
        : all.filter(({ imported }) => !imported).map(({ colorway }) => colorway.id),
    );
  const selectable = shown.filter(({ imported }) => !imported);
  const allPicked =
    selectable.length > 0 && selectable.every(({ colorway }) => checked.has(colorway.id));
  const present = ColorFamily.literals.filter((family) =>
    all.some(({ colorway }) => colorway.colorFamily === family),
  );

  const others = [...groupByYarn(selection.picks).values()].filter(
    (group) => group[0]?.yarnId !== yarnId,
  );

  const toPick = ({ colorway }: (typeof all)[number]): Pick => ({
    id: colorway.id,
    name: colorway.name,
    colorFamily: colorway.colorFamily,
    exactColor: Option.getOrNull(colorway.exactColor),
    coverPhoto: Option.getOrNull(colorway.coverPhoto),
    catalogId,
    catalogName,
    yarnId,
    yarnName,
  });
  const apply = (rows: typeof all, on: boolean) => {
    const next = new Set(checked);
    for (const { colorway, imported } of rows) {
      if (on && !imported) next.add(colorway.id);
      else next.delete(colorway.id);
    }
    setDraft(next);
  };

  const commit = (then: () => void) => () => {
    selection.commit(yarnId, all.filter(({ colorway }) => checked.has(colorway.id)).map(toPick));
    then();
  };
  const total = others.reduce((sum, group) => sum + group.length, 0) + checked.size;

  const click = (index: number, shift: boolean) => {
    const row = shown[index];
    if (!row || row.imported) return;
    const on = !checked.has(row.colorway.id);
    const from = shift ? (last.current ?? index) : index;
    apply(shown.slice(Math.min(from, index), Math.max(from, index) + 1), on);
    last.current = index;
  };

  return (
    <Panel titleId={titleId} title={t("catalog.q3", { yarn: yarnName })}>
      {others.length > 0 && (
        <p className={styles.note}>
          <Icon name="info" size={20} />
          <span>
            {t("catalog.alsoChosen")} :{" "}
            {others.map((group) => `${group[0]?.yarnName} (${group.length})`).join(" · ")}
          </span>
        </p>
      )}
      <div className={styles.filters}>
        <SearchBox
          id={searchId}
          label={t("catalog.searchColorways")}
          value={query}
          onChange={setQuery}
        />
        <fieldset className={styles.fams}>
          <legend className={styles.srOnly}>{t("catalog.families")}</legend>
          {present.map((family) => (
            <button
              key={family}
              type="button"
              className={styles.fam}
              aria-pressed={families.includes(family)}
              onClick={() =>
                setFamilies((list) =>
                  list.includes(family) ? list.filter((f) => f !== family) : [...list, family],
                )
              }
            >
              <Swatch color={colorFamilyColors[family]} className={styles.famDot} />
              {t(`directory.colorFamilies.${family}`)}
              <span className={styles.num}>
                {all.filter(({ colorway }) => colorway.colorFamily === family).length}
              </span>
            </button>
          ))}
        </fieldset>
        <div className={styles.bulk}>
          <span>{t("catalog.colorwayCount", { count: shown.length })}</span>
          {selectable.length > 0 && (
            <Button variant="quiet" size="sm" onClick={() => apply(selectable, !allPicked)}>
              {allPicked
                ? t("catalog.unselectAll")
                : t("catalog.selectAll", { count: selectable.length })}
            </Button>
          )}
        </div>
      </div>

      {isPending ? (
        <Skeleton />
      ) : shown.length === 0 ? (
        <NoResults
          query={query}
          onClear={() => {
            setQuery("");
            setFamilies([]);
          }}
        />
      ) : (
        <ul className={styles.cols}>
          {shown.map((row, index) => {
            const { colorway, imported } = row;
            return (
              <li key={colorway.id}>
                <label className={styles.co} data-owned={imported || undefined}>
                  <input
                    className={styles.coInput}
                    type="checkbox"
                    checked={imported || checked.has(colorway.id)}
                    disabled={imported}
                    readOnly
                    onClick={(event) => click(index, event.shiftKey)}
                  />
                  <Swatch
                    photo={Option.getOrNull(colorway.coverPhoto)}
                    color={shade({
                      colorFamily: colorway.colorFamily,
                      exactColor: Option.getOrNull(colorway.exactColor),
                    })}
                  />
                  <span className={styles.coName}>
                    <Highlight text={colorway.name} query={query} />
                  </span>
                  {imported ? (
                    <Tag tone="success">{t("catalog.alreadyImported")}</Tag>
                  ) : (
                    <span className={styles.coMark} aria-hidden="true">
                      <Icon name="check" size={16} />
                    </span>
                  )}
                </label>
              </li>
            );
          })}
        </ul>
      )}

      <Bar count={total}>
        <Button icon="plus" onClick={commit(onAddYarn)}>
          {t("catalog.addYarn")}
        </Button>
        <Button variant="primary" disabled={total === 0} onClick={commit(onReview)}>
          {t("catalog.review")}
        </Button>
      </Bar>
    </Panel>
  );
};

const ReviewStep = ({
  titleId,
  selection,
  importing,
  failure,
  onBack,
  onEdit,
  onSubmit,
}: {
  titleId: string;
  selection: Selection;
  importing: boolean;
  failure: string | undefined;
  onBack: () => void;
  onEdit: (pick: Pick) => void;
  onSubmit: () => void;
}) => {
  const { t } = useTranslation();
  const groups = [...groupByYarn(selection.picks).values()];

  if (groups.length === 0)
    return (
      <Panel titleId={titleId} title={t("catalog.q4")}>
        <EmptyState
          mood="thinking"
          title={t("catalog.emptySelection")}
          mascotLabel={t("catalog.emptyMascot")}
          action={
            <Button variant="primary" render={<Link to="/directory/import" />} nativeButton={false}>
              {t("catalog.pickCatalog")}
            </Button>
          }
        />
      </Panel>
    );

  return (
    <Panel titleId={titleId} title={t("catalog.q4")}>
      <p className={styles.note}>
        <Icon name="info" size={20} />
        {t("catalog.importHint")}
      </p>
      {failure && (
        <p className={styles.error} role="alert">
          <Icon name="error" size={20} />
          {failure}
        </p>
      )}
      <div>
        {groups.map((group) => {
          const first = group[0];
          return (
            <section key={first?.yarnId} className={styles.group}>
              <header className={styles.groupHead}>
                <div>
                  <h3 className={styles.groupName}>{first?.yarnName}</h3>
                  <p className={styles.muted}>
                    {first?.catalogName} · {t("catalog.colorwayCount", { count: group.length })}
                  </p>
                </div>
                {first && (
                  <Button variant="quiet" size="sm" onClick={() => onEdit(first)}>
                    {t("catalog.edit")}
                  </Button>
                )}
              </header>
              <ul className={styles.chips}>
                {group.map((pick) => (
                  <li key={pick.id} className={styles.chip}>
                    <Swatch color={shade(pick)} photo={pick.coverPhoto} />
                    {pick.name}
                    <button
                      type="button"
                      aria-label={t("catalog.remove", { name: pick.name })}
                      onClick={() => selection.remove(new Set<CatalogColorwayId>([pick.id]))}
                    >
                      <Icon name="close" size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      <Bar count={selection.picks.length}>
        <Button
          variant="quiet"
          icon="chevron-left"
          aria-label={t("catalog.back")}
          onClick={onBack}
        />
        <Button variant="primary" disabled={importing} onClick={onSubmit}>
          {importing
            ? t("catalog.importing")
            : t("catalog.submit", { count: selection.picks.length })}
        </Button>
      </Bar>
    </Panel>
  );
};
