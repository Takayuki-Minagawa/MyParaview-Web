import { memo } from "react";
import type { Language, ThemeMode } from "../i18n";
import { useMessages } from "../i18n-context";
import type { BrowserCapabilities } from "../lib/capabilities";
import type { BackgroundChoice } from "../hooks/useLayoutPreferences";

export interface AuthBarState {
  ready: boolean;
  configured: boolean;
  authenticated: boolean;
}

export interface TopBarProps {
  browserCapabilities: BrowserCapabilities;
  hasParaviewWorker: boolean;
  authState: AuthBarState;
  onLogin: () => void;
  onLogout: () => void;
  language: Language;
  onLanguage: (language: Language) => void;
  theme: ThemeMode;
  onTheme: (theme: ThemeMode) => void;
  backgroundChoice: BackgroundChoice;
  onBackgroundChoice: (choice: BackgroundChoice) => void;
  canCopyShareLink: boolean;
  shareCopied: boolean;
  onCopyShareLink: () => void;
  comparisonEnabled: boolean;
  canToggleComparison: boolean;
  onToggleComparison: () => void;
  onOpenManual: () => void;
  onResetPreferences: () => void;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  onToggleLeft: () => void;
  onToggleRight: () => void;
  onMaximizeViewer: () => void;
  onResetLayout: () => void;
  errors: string[];
  onDismissError: (index: number) => void;
}

export const TopBar = memo(function TopBar({
  browserCapabilities,
  hasParaviewWorker,
  authState,
  onLogin,
  onLogout,
  language,
  onLanguage,
  theme,
  onTheme,
  backgroundChoice,
  onBackgroundChoice,
  canCopyShareLink,
  shareCopied,
  onCopyShareLink,
  comparisonEnabled,
  canToggleComparison,
  onToggleComparison,
  onOpenManual,
  onResetPreferences,
  leftCollapsed,
  rightCollapsed,
  onToggleLeft,
  onToggleRight,
  onMaximizeViewer,
  onResetLayout,
  errors,
  onDismissError,
}: TopBarProps) {
  const t = useMessages();
  const leftToggleLabel = `${t.datasetPanel.datasets}: ${leftCollapsed ? t.layout.panelOpen : t.layout.panelClose}`;
  const rightToggleLabel = `${t.properties.title}: ${rightCollapsed ? t.layout.panelOpen : t.layout.panelClose}`;

  return (
    <header className="topbar">
      <span className="logo">◵ {t.common.appName}</span>
      <span className="subtitle">{t.common.subtitle}</span>
      <span className="capability-badge" title={t.capabilities.title}>
        {browserCapabilities.renderer} · {browserCapabilities.webgpu ? t.capabilities.webgpuDetected : t.capabilities.webgpuMissing}
        {` · ${browserCapabilities.wasm ? t.capabilities.wasmAvailable : t.capabilities.wasmMissing}`}
        {hasParaviewWorker ? ` · ${t.capabilities.worker}` : ""}
      </span>
      <div className="auth-controls">
        {!authState.ready ? (
          <span className="muted">{t.auth.checking}</span>
        ) : authState.configured && !authState.authenticated ? (
          <button type="button" onClick={onLogin}>{t.auth.login}</button>
        ) : authState.configured ? (
          <button type="button" onClick={onLogout}>{t.auth.logout}</button>
        ) : null}
      </div>
      <div className="mode-controls" role="group" aria-label={t.common.displaySettings}>
        <div className="segmented" role="group" aria-label={t.layout.themeGroup}>
          <button type="button" aria-pressed={theme === "light"} onClick={() => onTheme("light")}>
            {t.common.light}
          </button>
          <button type="button" aria-pressed={theme === "dark"} onClick={() => onTheme("dark")}>
            {t.common.dark}
          </button>
        </div>
        <div className="segmented" role="group" aria-label={t.layout.languageGroup}>
          <button type="button" aria-pressed={language === "ja"} onClick={() => onLanguage("ja")}>
            {t.common.japanese}
          </button>
          <button type="button" aria-pressed={language === "en"} onClick={() => onLanguage("en")}>
            {t.common.english}
          </button>
        </div>
        <select
          aria-label={t.properties.background}
          value={backgroundChoice}
          onChange={(event) => onBackgroundChoice(event.target.value as BackgroundChoice)}
        >
          {(Object.keys(t.properties.backgroundNames) as Array<
            keyof typeof t.properties.backgroundNames
          >).map((choice) => (
            <option key={choice} value={choice}>
              {t.properties.backgroundNames[choice]}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={onCopyShareLink}
          disabled={!canCopyShareLink}
          title={canCopyShareLink ? undefined : t.connection.projectRequired}
        >
          {shareCopied ? t.common.copied : t.common.copyLink}
        </button>
        <button
          type="button"
          aria-pressed={comparisonEnabled}
          disabled={!canToggleComparison}
          onClick={onToggleComparison}
        >
          {t.viewer.comparisonToggle}
        </button>
        <button type="button" onClick={onOpenManual}>{t.common.manual}</button>
        <button type="button" onClick={onResetPreferences} title={t.layout.resetPreferencesHint}>
          {t.layout.resetPreferences}
        </button>
      </div>
      <div className="panel-toggles" role="group" aria-label={t.layout.panelsGroup}>
        <button
          type="button"
          aria-expanded={!leftCollapsed}
          aria-controls="dataset-panel"
          aria-label={leftToggleLabel}
          title={leftToggleLabel}
          onClick={onToggleLeft}
        >
          {t.datasetPanel.datasets}
        </button>
        <button
          type="button"
          aria-expanded={!rightCollapsed}
          aria-controls="properties-panel"
          aria-label={rightToggleLabel}
          title={rightToggleLabel}
          onClick={onToggleRight}
        >
          {t.properties.title}
        </button>
        <button type="button" onClick={onMaximizeViewer} disabled={leftCollapsed && rightCollapsed}>
          {t.layout.maximizeViewer}
        </button>
        <button type="button" onClick={onResetLayout}>{t.layout.resetLayout}</button>
      </div>
      {errors.map((message, index) => (
        <span key={message} className="error-banner" role="alert">
          {message}
          <button
            type="button"
            className="link-button"
            aria-label={t.common.dismiss}
            onClick={() => onDismissError(index)}
          >
            ×
          </button>
        </span>
      ))}
    </header>
  );
});
