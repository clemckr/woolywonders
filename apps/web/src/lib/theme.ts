export type Theme = "auto" | "light" | "dark";

const KEY = "theme";

export const getTheme = (): Theme => {
  const stored = localStorage.getItem(KEY);
  return stored === "light" || stored === "dark" ? stored : "auto";
};

/** `auto` follows the OS: tokens.css only forces a scheme when `data-theme` is set. */
export const setTheme = (theme: Theme) => {
  if (theme === "auto") {
    localStorage.removeItem(KEY);
    delete document.documentElement.dataset.theme;
  } else {
    localStorage.setItem(KEY, theme);
    document.documentElement.dataset.theme = theme;
  }
};

setTheme(getTheme());
