import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./locales/en.json";
import sw from "./locales/sw.json";
import fr from "./locales/fr.json";
import es from "./locales/es.json";
import de from "./locales/de.json";

export const APP_LANGUAGES = ["en", "sw", "fr", "es", "de"] as const;
export type AppLanguage = (typeof APP_LANGUAGES)[number];
export const LANGUAGE_NAMES: Record<AppLanguage, string> = {
  en: "English",
  sw: "Kiswahili",
  fr: "Français",
  es: "Español",
  de: "Deutsch",
};
export const LANGUAGE_STORAGE_KEY = "medibook_language";

/**
 * A language the guest explicitly picked (onboarding gate or the guest
 * switcher). Kept separate from `LANGUAGE_STORAGE_KEY` because i18n's detector
 * writes that key eagerly on first load. `SessionProvider` reads this marker
 * after sign-in so the choice also becomes the account language instead of
 * being overwritten by the account's previous value.
 */
export const LANGUAGE_CHOICE_STORAGE_KEY = "medibook_language_choice";

export function isAppLanguage(value: unknown): value is AppLanguage {
  return typeof value === "string" && APP_LANGUAGES.includes(value as AppLanguage);
}

export function normalizeLanguage(value: string | null | undefined): AppLanguage | null {
  if (!value) return null;
  const normalized = value.toLowerCase().split(/[-_]/)[0];
  return isAppLanguage(normalized) ? normalized : null;
}

export function getStoredLanguage(): AppLanguage | null {
  if (typeof window === "undefined") return null;
  try {
    return normalizeLanguage(window.localStorage.getItem(LANGUAGE_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** Remember an explicit guest choice so a later sign-in can keep it. */
export function rememberLanguageChoice(language: AppLanguage): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LANGUAGE_CHOICE_STORAGE_KEY, language);
  } catch {
    /* Private mode with storage disabled — the current visit still switches. */
  }
}

export function getRememberedLanguageChoice(): AppLanguage | null {
  if (typeof window === "undefined") return null;
  try {
    return normalizeLanguage(window.localStorage.getItem(LANGUAGE_CHOICE_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function clearRememberedLanguageChoice(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(LANGUAGE_CHOICE_STORAGE_KEY);
  } catch {
    /* Nothing to clean up when storage is unavailable. */
  }
}

function syncDocumentLanguage(language: string) {
  const normalized = normalizeLanguage(language) ?? "en";
  if (typeof document !== "undefined") document.documentElement.lang = normalized;
}

/**
 * Start from the language the user last chose on this device, or English.
 * There is deliberately no browser/account auto-detection: the language only
 * changes when the user picks one in the language selector.
 */
i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    sw: { translation: sw },
    fr: { translation: fr },
    es: { translation: es },
    de: { translation: de },
  },
  lng: getStoredLanguage() ?? "en",
  supportedLngs: [...APP_LANGUAGES],
  nonExplicitSupportedLngs: true,
  load: "languageOnly",
  fallbackLng: "en",
  interpolation: { escapeValue: false },
});

i18n.on("languageChanged", (language) => {
  const normalized = normalizeLanguage(language) ?? "en";
  syncDocumentLanguage(normalized);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, normalized);
    } catch {
      /* Storage unavailable — the current visit still switches. */
    }
  }
});

syncDocumentLanguage(i18n.resolvedLanguage ?? i18n.language ?? "en");

/** Change the UI language immediately, and persist the guest/device choice. */
export async function changeAppLanguage(language: AppLanguage): Promise<void> {
  await i18n.changeLanguage(language);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
    } catch {
      /* Storage unavailable — the current visit still switches. */
    }
  }
  syncDocumentLanguage(language);
}

export default i18n;
