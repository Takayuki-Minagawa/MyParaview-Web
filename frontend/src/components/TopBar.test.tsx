import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MESSAGES } from "../i18n";
import { MessagesProvider } from "../i18n-context";
import { TopBar, type TopBarProps } from "./TopBar";

const en = MESSAGES.en;

function renderTopBar(overrides: Partial<TopBarProps> = {}) {
  const props: TopBarProps = {
    browserCapabilities: { renderer: "vtk.js WebGL", webgpu: false, wasm: true },
    hasParaviewWorker: false,
    authState: { ready: true, configured: false, authenticated: false },
    onLogin: vi.fn(),
    onLogout: vi.fn(),
    language: "en",
    onLanguage: vi.fn(),
    theme: "dark",
    onTheme: vi.fn(),
    backgroundChoice: "theme",
    onBackgroundChoice: vi.fn(),
    canCopyShareLink: true,
    shareCopied: false,
    onCopyShareLink: vi.fn(),
    comparisonEnabled: false,
    canToggleComparison: true,
    onToggleComparison: vi.fn(),
    onOpenManual: vi.fn(),
    onResetPreferences: vi.fn(),
    leftCollapsed: false,
    rightCollapsed: false,
    onToggleLeft: vi.fn(),
    onToggleRight: vi.fn(),
    onMaximizeViewer: vi.fn(),
    onResetLayout: vi.fn(),
    errors: [],
    onDismissError: vi.fn(),
    ...overrides,
  };
  render(
    <MessagesProvider language="en">
      <TopBar {...props} />
    </MessagesProvider>,
  );
  return props;
}

describe("TopBar", () => {
  it("dispatches theme, language, background, share, comparison, manual, reset, and panel actions", () => {
    const props = renderTopBar({ hasParaviewWorker: true });

    fireEvent.click(screen.getByRole("button", { name: en.common.light }));
    expect(props.onTheme).toHaveBeenCalledWith("light");

    fireEvent.click(screen.getByRole("button", { name: en.common.japanese }));
    expect(props.onLanguage).toHaveBeenCalledWith("ja");

    fireEvent.change(screen.getByLabelText(en.properties.background), { target: { value: "black" } });
    expect(props.onBackgroundChoice).toHaveBeenCalledWith("black");

    fireEvent.click(screen.getByRole("button", { name: en.common.copyLink }));
    expect(props.onCopyShareLink).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: en.viewer.comparisonToggle }));
    expect(props.onToggleComparison).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: en.common.manual }));
    expect(props.onOpenManual).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: en.layout.resetPreferences }));
    expect(props.onResetPreferences).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: en.layout.maximizeViewer }));
    expect(props.onMaximizeViewer).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: en.layout.resetLayout }));
    expect(props.onResetLayout).toHaveBeenCalledTimes(1);
  });

  it("reflects auth states, copied/disabled share link, and collapsed panel states", () => {
    const checking = renderTopBar({ authState: { ready: false, configured: true, authenticated: false } });
    expect(screen.getByText(en.auth.checking)).toBeTruthy();
    expect(checking.onLogin).not.toHaveBeenCalled();

    const unauth = renderTopBar({
      authState: { ready: true, configured: true, authenticated: false },
      canCopyShareLink: false,
      leftCollapsed: true,
      rightCollapsed: true,
    });
    fireEvent.click(screen.getByRole("button", { name: en.auth.login }));
    expect(unauth.onLogin).toHaveBeenCalledTimes(1);
    const maximizeButtons = screen.getAllByRole("button", { name: en.layout.maximizeViewer });
    expect((maximizeButtons[maximizeButtons.length - 1] as HTMLButtonElement).disabled).toBe(true);

    const authed = renderTopBar({
      authState: { ready: true, configured: true, authenticated: true },
      shareCopied: true,
    });
    expect(screen.getByRole("button", { name: en.common.copied })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: en.auth.logout }));
    expect(authed.onLogout).toHaveBeenCalledTimes(1);
  });

  it("renders error banners and dismisses the clicked entry", () => {
    const onDismissError = vi.fn();
    renderTopBar({ errors: ["Upload failed", "Network error"], onDismissError });

    expect(screen.getAllByRole("alert")).toHaveLength(2);
    const dismissButtons = screen.getAllByRole("button", { name: en.common.dismiss });
    fireEvent.click(dismissButtons[1]);
    expect(onDismissError).toHaveBeenCalledWith(1);
  });
});
