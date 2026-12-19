import { useCallback, useEffect, useMemo, useState } from "react";
import type { Language, ThemeMode } from "../i18n";

export const LANGUAGE_STORAGE_KEY = "pvweb-language";
export const THEME_STORAGE_KEY = "pvweb-theme";

function safeStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

const systemTheme = (): ThemeMode =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: light)").matches
    ? "light"
    : "dark";

const readStoredLanguage = (): Language => {
  try {
    const value = safeStorage()?.getItem(LANGUAGE_STORAGE_KEY);
    return value === "en" ? "en" : "ja";
  } catch {
    return "ja";
  }
};

const hasStoredLanguage = (): boolean => {
  try {
    const value = safeStorage()?.getItem(LANGUAGE_STORAGE_KEY);
    return value === "ja" || value === "en";
  } catch {
    return false;
  }
};

const readStoredTheme = (): ThemeMode => {
  try {
    const value = safeStorage()?.getItem(THEME_STORAGE_KEY);
    if (value === "light" || value === "dark") return value;
  } catch {
    /* fall back to system theme */
  }
  return systemTheme();
};

const hasStoredTheme = (): boolean => {
  try {
    const value = safeStorage()?.getItem(THEME_STORAGE_KEY);
    return value === "light" || value === "dark";
  } catch {
    return false;
  }
};

/** Persisted UI language and color theme (tracking defaults/OS preference until explicitly set). */
export function useAppearancePreferences() {
  const [language, setLanguageState] = useState<Language>(readStoredLanguage);
  const [languageExplicit, setLanguageExplicit] = useState(hasStoredLanguage);
  const [theme, setThemeState] = useState<ThemeMode>(readStoredTheme);
  // Only an explicit choice is persisted; otherwise the theme keeps
  // following the system preference on later visits.
  const [themeExplicit, setThemeExplicit] = useState(hasStoredTheme);

  const setLanguage = useCallback((next: Language) => {
    setLanguageExplicit(true);
    setLanguageState(next);
  }, []);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeExplicit(true);
    setThemeState(next);
  }, []);

  const resetAppearance = useCallback(() => {
    setLanguageExplicit(false);
    setLanguageState("ja");
    setThemeExplicit(false);
    setThemeState(systemTheme());
    try {
      safeStorage()?.removeItem(LANGUAGE_STORAGE_KEY);
      safeStorage()?.removeItem(THEME_STORAGE_KEY);
    } catch {
      /* ignore storage failures */
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dataset.theme = theme;
    try {
      if (languageExplicit) safeStorage()?.setItem(LANGUAGE_STORAGE_KEY, language);
      else safeStorage()?.removeItem(LANGUAGE_STORAGE_KEY);
      if (themeExplicit) safeStorage()?.setItem(THEME_STORAGE_KEY, theme);
      else safeStorage()?.removeItem(THEME_STORAGE_KEY);
    } catch {
      /* ignore storage failures */
    }
  }, [language, languageExplicit, theme, themeExplicit]);

  return useMemo(() => ({
    language,
    setLanguage,
    theme,
    setTheme,
    resetAppearance,
  }), [language, setLanguage, theme, setTheme, resetAppearance]);
}
