import { memo } from "react";
import { useMessages } from "../../i18n-context";
import { colorMapCssGradient } from "../../lib/colormap";
import { canUseLogScale, logScaleMidpoint } from "../../lib/viewer/color";
import type { ColorMapName, ScalarSelection } from "../../types";
import type { ProbeResult } from "../../lib/viewer/probe";
import type { MeasurementResult, MeasurementSettings } from "../../lib/viewer/measurementTool";

export interface ViewerOverlaysProps {
  renderable: boolean;
  planeToolAvailable: boolean;
  url: string | null;
  datasetType?: string | null;
  tableReady: boolean;
  emptyMessage?: string;
  status: string;
  probeEnabled: boolean;
  probeResult: ProbeResult | null;
  onCloseProbe: () => void;
  measurementSettings: MeasurementSettings;
  measurementResult: MeasurementResult | null;
  copyNotice: string | null;
  onCopyText: (text: string) => void;
  colorBy: ScalarSelection | null;
  colorRange: [number, number] | null;
  colorMap: ColorMapName;
  colorMapInverted?: boolean;
  logScale?: boolean;
  componentLabel?: string | null;
  legendVisible: boolean;
}

export const ViewerOverlays = memo(function ViewerOverlays({
  renderable,
  planeToolAvailable,
  url,
  datasetType,
  tableReady,
  emptyMessage,
  status,
  probeEnabled,
  probeResult,
  onCloseProbe,
  measurementSettings,
  measurementResult,
  copyNotice,
  onCopyText,
  colorBy,
  colorRange,
  colorMap,
  colorMapInverted = false,
  logScale = false,
  componentLabel = null,
  legendVisible,
}: ViewerOverlaysProps) {
  const messages = useMessages();

  const probeAsText = () => {
    if (!probeResult) return "";
    const lines = [
      `${messages.viewer.probePosition}: ${probeResult.worldPosition?.map((value) => Number(value).toPrecision(6)).join(", ") ?? "-"}`,
      `${messages.viewer.probePoint}: ${probeResult.pointId ?? "-"}`,
      `${messages.viewer.probeCell}: ${probeResult.cellId ?? "-"}`,
      ...probeResult.values.map((entry) => `${entry.association} ${entry.name}: ${entry.value.toPrecision(7)}`),
      messages.common.unitsUndefined,
    ];
    return lines.join("\n");
  };

  return (
    <>
      {planeToolAvailable && probeEnabled && probeResult && (
        <div
          className="probe-tooltip"
          role="status"
          style={{
            left: probeResult.displayPosition[0] + 12,
            bottom: probeResult.displayPosition[1] + 12,
          }}
        >
          <button
            type="button"
            className="probe-close"
            aria-label={messages.common.close}
            onClick={onCloseProbe}
          >
            ×
          </button>
          {probeResult.worldPosition && (
            <div>
              <strong>{messages.viewer.probePosition}</strong>{" "}
              {probeResult.worldPosition.map((value) => Number(value).toPrecision(6)).join(", ")}
            </div>
          )}
          <div>
            {messages.viewer.probePoint}: {probeResult.pointId ?? "—"}
            {" · "}{messages.viewer.probeCell}: {probeResult.cellId ?? "—"}
          </div>
          {probeResult.values.length ? (
            <dl>
              {probeResult.values.map((entry) => (
                <div key={`${entry.association}:${entry.name}`}>
                  <dt>{entry.association} · {entry.name}</dt>
                  <dd>{entry.value.toPrecision(7)}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <div>{messages.viewer.probeNoScalars}</div>
          )}
          <div className="row">
            <button type="button" onClick={() => onCopyText(probeAsText())}>
              {messages.common.copyText}
            </button>
            <span className="muted">{messages.common.unitsUndefined}</span>
          </div>
        </div>
      )}
      {planeToolAvailable && measurementSettings.enabled && (
        <div className="measurement-readout" role="status">
          {measurementResult
            ? measurementResult.mode === "distance"
              ? `${messages.viewer.distance}: ${measurementResult.value.toPrecision(7)}`
              : `${messages.viewer.angle}: ${measurementResult.value.toPrecision(6)}°`
            : measurementSettings.mode === "distance"
              ? messages.viewer.distanceHint
              : messages.viewer.angleHint}
          {measurementResult && (
            <>
              {" "}
              <button
                type="button"
                className="link-button"
                onClick={() => onCopyText(
                  measurementResult.mode === "distance"
                    ? `${messages.viewer.distance}: ${measurementResult.value.toPrecision(7)} (${messages.common.unitsUndefined})`
                    : `${messages.viewer.angle}: ${measurementResult.value.toPrecision(6)} deg`,
                )}
              >
                {messages.common.copyText}
              </button>
            </>
          )}
        </div>
      )}
      {copyNotice && <div className="copy-notice" role="status">{copyNotice}</div>}
      {!renderable && (
        <div className="viewer-overlay">
          {!url
            ? emptyMessage ?? messages.viewer.chooseDataset
            : datasetType === "Table" && !tableReady
              ? messages.viewer.chooseDistinctColumns
              : datasetType
                ? `“${datasetType}” ${messages.viewer.unsupportedPrefix}`
                : messages.viewer.chooseDataset}
        </div>
      )}
      {renderable && status && <div className="viewer-overlay">{status}</div>}
      {renderable && colorBy && colorRange && legendVisible && (() => {
        const effectiveLogScale = logScale && canUseLogScale(colorRange);
        const componentSuffix = componentLabel ? ` (${componentLabel})` : "";
        const scaleSuffix = effectiveLogScale ? " [log]" : "";
        return (
          <div className="color-legend" role="region" aria-label={messages.viewer.colorLegend}>
            <strong>{colorBy.association} · {colorBy.name}{componentSuffix}{scaleSuffix}</strong>
            <div
              className="color-legend-gradient"
              style={{ background: colorMapCssGradient(colorMap, colorMapInverted) }}
            />
            <div className="color-legend-values">
              <span>{colorRange[0].toPrecision(5)}</span>
              {effectiveLogScale && (
                <span>{logScaleMidpoint(colorRange).toPrecision(4)}</span>
              )}
              <span>{colorRange[1].toPrecision(5)}</span>
            </div>
          </div>
        );
      })()}
    </>
  );
});
