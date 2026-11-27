import * as i18next from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import { initReactI18next } from "react-i18next";

import en from "@/assets/i18n/en.json";
import fr from "@/assets/i18n/fr.json";

const LANG_KEY = "lang";

const i18n = i18next.use(LanguageDetector).use(initReactI18next);

i18n.on("languageChanged", (lng) => {
  document.documentElement.lang = lng;
});

void i18n.init({
  supportedLngs: ["en", "fr"],
  fallbackLng: "en",
  // Only an explicit pick (setLanguage) is remembered; otherwise follow the browser on every load.
  // Own key: the detector's default `i18nextLng` cached whatever it saw on the first visit, forever.
  detection: { order: ["localStorage", "navigator"], lookupLocalStorage: LANG_KEY, caches: [] },
  debug: import.meta.env.DEV,
  interpolation: {
    // React already escapes passed in values to avoid xss injection
    escapeValue: false,
  },
  resources: {
    en: {
      translation: en,
    },
    fr: {
      translation: fr,
    },
  },
});

export const setLanguage = (lng: string) => {
  localStorage.setItem(LANG_KEY, lng);
  void i18n.changeLanguage(lng);
};

export default i18n;

/** A route's `head`: the browser tab title, the page then the app; the app alone when the page has none. */
export const pageTitle = (page?: string) => ({
  meta: [{ title: page ? `${page} | WoolyWonders` : "WoolyWonders" }],
});
