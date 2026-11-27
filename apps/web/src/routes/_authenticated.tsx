import {
  createFileRoute,
  Link,
  Outlet,
  redirect,
  useLocation,
  useMatches,
  useNavigate,
} from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { AccountMenu } from "#/components/account-menu.tsx";
import { NavBar, NavBarItem } from "#/components/nav-bar.tsx";
import { Tabs } from "#/components/tabs.tsx";
import { sessionQueryOptions } from "#/core/auth/use-auth.ts";

import styles from "./-app-layout.module.css";

const SECTIONS = [
  {
    id: "laines",
    icon: "yarn",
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
  {
    id: "patterns",
    icon: "pattern",
    hue: "patterns",
    label: "nav.patterns",
    title: "nav.patternsTitle",
    lede: "nav.patternsLede",
    views: "nav.patternsViews",
    tabs: [{ to: "/patterns", label: "patterns.title" }],
  },
  {
    id: "projets",
    icon: "project",
    hue: "projets",
    label: "nav.projects",
    title: "nav.projectsTitle",
    lede: "nav.projectsLede",
    views: "nav.projectsViews",
    tabs: [{ to: "/projects", label: "projects.title" }],
  },
] as const;

/** Logged-in layout: sidebar (≥1200px), compact rail (≥721px) or bottom bar (mobile). */
const AppLayout = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const pathname = useLocation({ select: (location) => location.pathname });
  // A share link belongs with the Patterns.
  const at = pathname.startsWith("/shared/") ? "/patterns" : pathname;
  const isCurrent = (to: string) => at === to || at.startsWith(`${to}/`);
  const account = isCurrent("/account");
  const section = SECTIONS.find((s) => s.tabs.some((item) => isCurrent(item.to))) ?? SECTIONS[0];
  // A section with a single view needs no tabs.
  const multiView = section.tabs.length > 1;
  const tab = section.tabs.find((item) => isCurrent(item.to)) ?? section.tabs[0];

  // Focus mode takes the whole screen: nothing but the Step being worked.
  // While it loads, fails or is not found, it stays in the app like any page.
  const focusing = useMatches({
    select: (matches) =>
      matches.some((match) => match.routeId.includes("/focus/") && match.status === "success"),
  });
  if (focusing) return <Outlet />;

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
              active={!account && s.id === section.id}
              submenu={
                !account &&
                multiView &&
                s.id === section.id && (
                  <nav className={styles.views} aria-label={t(section.views)}>
                    {section.tabs.map((item) => (
                      <Link key={item.to} to={item.to} className={styles.view}>
                        {t(item.label)}
                      </Link>
                    ))}
                  </nav>
                )
              }
            />
          ))}
          <NavBarItem
            render={<Link to="/account" className={styles.accountTab} />}
            icon="account"
            label={t("nav.account")}
            active={account}
          />
        </NavBar>
        <div className={styles.account}>
          <AccountMenu />
        </div>
      </aside>
      <main className={styles.main}>
        <div className={styles.content}>
          <header className={styles.header}>
            <h1 className={styles.title}>{t(account ? "nav.account" : section.title)}</h1>
            {!account && (
              <p className={styles.lede}>{t("lede" in tab ? tab.lede : section.lede)}</p>
            )}
          </header>
          {!account && multiView && (
            <Tabs
              className={styles.tabs}
              items={section.tabs.map((item) => ({ id: item.to, label: t(item.label) }))}
              value={tab.to}
              onValueChange={(to) => void navigate({ to })}
              label={t(section.views)}
            />
          )}
          <Outlet />
        </div>
      </main>
    </div>
  );
};

export const Route = createFileRoute("/_authenticated")({
  beforeLoad: async ({ context, location }) => {
    const user = await context.queryClient.query({ ...sessionQueryOptions, staleTime: "static" });
    // Signing in comes back to the page asked for, e.g. a share link.
    if (!user) {
      throw redirect({
        to: "/login",
        search: location.href === "/" ? {} : { redirect: location.href },
      });
    }
    return { user };
  },
  component: AppLayout,
});
