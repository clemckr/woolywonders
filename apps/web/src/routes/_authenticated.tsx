import {
  createFileRoute,
  Link,
  Outlet,
  redirect,
  useLocation,
  useNavigate,
} from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { NavBar, NavBarItem } from "#/components/nav-bar.tsx";
import { Tabs } from "#/components/tabs.tsx";
import { sessionQueryOptions } from "#/core/auth/use-auth.ts";

import styles from "./-app-layout.module.css";

// ponytail: only Laines has routes; add Patterns / Projets here when theirs exist.
const SECTIONS = [
  {
    id: "laines",
    icon: "laine",
    hue: "laines",
    label: "nav.yarn",
    title: "nav.yarnTitle",
    lede: "nav.yarnLede",
    views: "nav.yarnViews",
    tabs: [
      // A view may replace its section's lede.
      { to: "/directory", label: "directory.title", lede: "directory.lede" },
      { to: "/stash", label: "stash.title" },
      { to: "/wishlist", label: "wishlist.title" },
    ],
  },
] as const;

/** Logged-in layout: sidebar (≥1200px), compact rail (≥721px) or bottom bar (mobile). */
const AppLayout = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const pathname = useLocation({ select: (location) => location.pathname });
  const isCurrent = (to: string) => pathname === to || pathname.startsWith(`${to}/`);
  const section = SECTIONS.find((s) => s.tabs.some((item) => isCurrent(item.to))) ?? SECTIONS[0];
  const tab = section.tabs.find((item) => isCurrent(item.to)) ?? section.tabs[0];

  return (
    <div className={styles.shell}>
      <aside className={styles.aside} aria-label={t("nav.label")}>
        <Link to="/" className={styles.brand}>
          <span className={styles.mark} aria-hidden="true">
            W
          </span>
          <span className={styles.wordmark}>WoolyWonders</span>
        </Link>
        <NavBar label={t("nav.sections")} className={styles.nav}>
          {SECTIONS.map((s) => (
            <NavBarItem
              key={s.id}
              render={<Link to={s.tabs[0].to} />}
              icon={s.icon}
              hue={s.hue}
              label={t(s.label)}
              active={s.id === section.id}
            />
          ))}
        </NavBar>
        <nav className={styles.views} aria-label={t(section.views)}>
          {section.tabs.map((item) => (
            <Link key={item.to} to={item.to} className={styles.view}>
              {t(item.label)}
            </Link>
          ))}
        </nav>
      </aside>
      <main className={styles.main}>
        <div className={styles.content}>
          <header className={styles.header}>
            <h1 className={styles.title}>{t(section.title)}</h1>
            <p className={styles.lede}>{t("lede" in tab ? tab.lede : section.lede)}</p>
          </header>
          <Tabs
            className={styles.tabs}
            items={section.tabs.map((item) => ({ id: item.to, label: t(item.label) }))}
            value={tab.to}
            onValueChange={(to) => void navigate({ to })}
            label={t(section.views)}
          />
          <Outlet />
        </div>
      </main>
    </div>
  );
};

export const Route = createFileRoute("/_authenticated")({
  beforeLoad: async ({ context }) => {
    const user = await context.queryClient.query({ ...sessionQueryOptions, staleTime: "static" });
    if (!user) throw redirect({ to: "/login" });
    return { user };
  },
  component: AppLayout,
});
