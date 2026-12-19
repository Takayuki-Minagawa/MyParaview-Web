import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LANGUAGE_STORAGE_KEY,
  THEME_STORAGE_KEY,
  useAppearancePreferences,
} from "./useAppearancePreferences";

describe("useAppearancePreferences", () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = "";
    delete document.documentElement.dataset.theme;
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it("does not write storage until changed, persists explicit choices, and clears both on reset", () => {
    const { result } = renderHook(() => useAppearancePreferences());
    expect(result.current.language).toBe("ja");
    expect(document.documentElement.lang).toBe("ja");
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();

    act(() => {
      result.current.setLanguage("en");
      result.current.setTheme("light");
    });
    expect(result.current.language).toBe("en");
    expect(result.current.theme).toBe("light");
    expect(document.documentElement.lang).toBe("en");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe("en");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");

    act(() => result.current.resetAppearance());
    expect(result.current.language).toBe("ja");
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it("restores stored preferences and falls back to prefers-color-scheme: light", () => {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === "(prefers-color-scheme: light)",
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const lightDefault = renderHook(() => useAppearancePreferences());
    expect(lightDefault.result.current.theme).toBe("light");
    lightDefault.unmount();

    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, "en");
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
    const restored = renderHook(() => useAppearancePreferences());
    expect(restored.result.current.language).toBe("en");
    expect(restored.result.current.theme).toBe("dark");
  });
});
