import * as i18next from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import { initReactI18next } from "react-i18next";

import en from "@/assets/i18n/en.json";
import fr from "@/assets/i18n/fr.json";

const i18n = i18next.use(LanguageDetector).use(initReactI18next);

void i18n.init({
  supportedLngs: ["en", "fr"],
  fallbackLng: "en",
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

export default i18n;
