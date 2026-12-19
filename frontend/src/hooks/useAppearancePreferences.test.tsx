import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import {
  LANGUAGE_STORAGE_KEY,
  THEME_STORAGE_KEY,
  useAppearancePreferences,
} from "./useAppearancePreferences";

describe("useAppearancePreferences", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = "";
    delete document.documentElement.dataset.theme;
  });

  it("persists language and explicit theme choices and resets cleanly", () => {
    const { result } = renderHook(() => useAppearancePreferences());
    expect(result.current.language).toBe("ja");
    expect(document.documentElement.lang).toBe("ja");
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
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });
});
