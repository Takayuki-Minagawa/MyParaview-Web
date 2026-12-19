import { memo, type Dispatch, type SetStateAction } from "react";
import { useMessages } from "../../i18n-context";
import type { CameraPreset } from "../../lib/viewer/vtkTypes";
import type { ClientPlaneSettings } from "../../lib/viewer/planeTool";
import type { MeasurementSettings } from "../../lib/viewer/measurementTool";
import {
  VECTOR_GLYPH_SCALE_MAX,
  VECTOR_GLYPH_SCALE_MIN,
  type VectorGlyphSettings,
  type VectorGlyphSummary,
} from "../../lib/viewer/vectorGlyph";

export interface PlaneDraft {
  origin: string[];
  normal: string[];
}

export interface ViewerToolbarsProps {
  renderable: boolean;
  planeToolAvailable: boolean;
  parallelProjection: boolean;
  onToggleProjection: () => void;
  onCameraPreset: (preset: CameraPreset) => void;
  dataInspectorAvailable?: boolean;
  dataInspectorOpen?: boolean;
  onToggleDataInspector?: () => void;
  probeEnabled: boolean;
  onToggleProbe: () => void;
  planeSettings: ClientPlaneSettings;
  onSelectPlaneMode: (mode: "clip" | "slice") => void;
  onPlaneAxis: (axis: "X" | "Y" | "Z") => void;
  onPlaneFlip: () => void;
  onPlaneReset: () => void;
  planeDraft: PlaneDraft;
  onPlaneDraftChange: Dispatch<SetStateAction<PlaneDraft>>;
  planeDraftInvalid: boolean;
  onApplyPlaneDraft: () => void;
  measurementSettings: MeasurementSettings;
  onSelectMeasurementMode: (mode: "distance" | "angle") => void;
  onMeasurementReset: () => void;
  vectorArrays: string[];
  vectorGlyphSettings: VectorGlyphSettings;
  onVectorGlyphSettingsChange: Dispatch<SetStateAction<VectorGlyphSettings>>;
  vectorGlyphSummary: VectorGlyphSummary | null;
}

const CAMERA_PRESETS: readonly CameraPreset[] = [
  "front",
  "back",
  "side",
  "top",
  "bottom",
  "isometric",
];

export const ViewerToolbars = memo(function ViewerToolbars({
  renderable,
  planeToolAvailable,
  parallelProjection,
  onToggleProjection,
  onCameraPreset,
  dataInspectorAvailable = false,
  dataInspectorOpen = false,
  onToggleDataInspector,
  probeEnabled,
  onToggleProbe,
  planeSettings,
  onSelectPlaneMode,
  onPlaneAxis,
  onPlaneFlip,
  onPlaneReset,
  planeDraft,
  onPlaneDraftChange,
  planeDraftInvalid,
  onApplyPlaneDraft,
  measurementSettings,
  onSelectMeasurementMode,
  onMeasurementReset,
  vectorArrays,
  vectorGlyphSettings,
  onVectorGlyphSettingsChange,
  vectorGlyphSummary,
}: ViewerToolbarsProps) {
  const messages = useMessages();

  return (
    <div className="viewer-tools">
      {renderable && (
        <div
          className="viewer-toolbar"
          role="toolbar"
          aria-label={messages.viewer.standardViews}
        >
          <button
            type="button"
            aria-pressed={parallelProjection}
            onClick={onToggleProjection}
            title={messages.viewer.projectionHint}
          >
            {messages.viewer.parallelProjection}
          </button>
          {CAMERA_PRESETS.map((preset) => (
            <button type="button" key={preset} onClick={() => onCameraPreset(preset)}>
              {messages.viewer[preset]}
            </button>
          ))}
          {dataInspectorAvailable && onToggleDataInspector && (
            <button
              type="button"
              aria-pressed={dataInspectorOpen}
              onClick={onToggleDataInspector}
            >
              {messages.viewer.spreadsheetToggle}
            </button>
          )}
        </div>
      )}
      {planeToolAvailable && (
        <div
          className="viewer-toolbar viewer-plane-toolbar"
          role="toolbar"
          aria-label={messages.viewer.planeTools}
        >
          <button type="button" aria-pressed={probeEnabled} onClick={onToggleProbe}>
            {messages.viewer.probe}
          </button>
          {(["clip", "slice"] as const).map((mode) => (
            <button
              type="button"
              key={mode}
              aria-pressed={planeSettings.enabled && planeSettings.mode === mode}
              onClick={() => onSelectPlaneMode(mode)}
            >
              {mode === "clip" ? messages.viewer.clientClip : messages.viewer.clientSlice}
            </button>
          ))}
          {(["distance", "angle"] as const).map((mode) => (
            <button
              type="button"
              key={mode}
              aria-pressed={measurementSettings.enabled && measurementSettings.mode === mode}
              onClick={() => onSelectMeasurementMode(mode)}
            >
              {mode === "distance" ? messages.viewer.measureDistance : messages.viewer.measureAngle}
            </button>
          ))}
          <button type="button" disabled={!measurementSettings.enabled} onClick={onMeasurementReset}>
            {messages.viewer.measureReset}
          </button>
          {(["X", "Y", "Z"] as const).map((axis) => (
            <button
              type="button"
              key={axis}
              aria-label={`${messages.viewer.planeNormal} ${axis}`}
              aria-pressed={planeSettings.axis === axis}
              disabled={!planeSettings.enabled}
              onClick={() => onPlaneAxis(axis)}
            >
              {axis}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={planeSettings.inverted}
            disabled={!planeSettings.enabled}
            onClick={onPlaneFlip}
          >
            {messages.viewer.planeFlip}
          </button>
          <button type="button" disabled={!planeSettings.enabled} onClick={onPlaneReset}>
            {messages.viewer.planeReset}
          </button>
        </div>
      )}
      {planeToolAvailable && planeSettings.enabled && (
        <form
          className="viewer-toolbar viewer-plane-numeric"
          aria-label={messages.viewer.planeNumeric}
          onSubmit={(event) => {
            event.preventDefault();
            onApplyPlaneDraft();
          }}
        >
          {(["origin", "normal"] as const).map((key) => (
            <fieldset key={key} className="plane-vector">
              <legend>{key === "origin" ? messages.plane.origin : messages.plane.normal}</legend>
              {(["X", "Y", "Z"] as const).map((axis, index) => (
                <input
                  key={axis}
                  type="number"
                  step="any"
                  aria-label={`${key === "origin" ? messages.plane.origin : messages.plane.normal} ${axis}`}
                  aria-invalid={planeDraftInvalid}
                  value={planeDraft[key][index]}
                  onChange={(event) => onPlaneDraftChange((current) => {
                    const next = [...current[key]];
                    next[index] = event.target.value;
                    return { ...current, [key]: next };
                  })}
                />
              ))}
            </fieldset>
          ))}
          <button type="submit">{messages.common.apply}</button>
          {planeDraftInvalid && (
            <span className="validation-error" role="alert">{messages.plane.invalid}</span>
          )}
        </form>
      )}
      {planeToolAvailable && vectorArrays.length > 0 && (
        <div
          className="viewer-toolbar viewer-vector-toolbar"
          role="toolbar"
          aria-label={messages.viewer.vectorGlyphTools}
        >
          <button
            type="button"
            aria-pressed={vectorGlyphSettings.enabled}
            onClick={() => onVectorGlyphSettingsChange((current) => ({
              ...current,
              enabled: !current.enabled,
            }))}
          >
            {messages.viewer.vectorGlyphToggle}
          </button>
          <label>
            <span>{messages.viewer.vectorArray}</span>
            <select
              aria-label={messages.viewer.vectorArray}
              value={vectorGlyphSettings.arrayName ?? ""}
              onChange={(event) => onVectorGlyphSettingsChange((current) => ({
                ...current,
                arrayName: event.target.value,
              }))}
            >
              {vectorArrays.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
          <label>
            <span>{messages.viewer.vectorScale}</span>
            <input
              aria-label={messages.viewer.vectorScale}
              type="range"
              min={VECTOR_GLYPH_SCALE_MIN}
              max={VECTOR_GLYPH_SCALE_MAX}
              step="0.1"
              value={vectorGlyphSettings.scale}
              onChange={(event) => onVectorGlyphSettingsChange((current) => ({
                ...current,
                scale: Number(event.target.value),
              }))}
            />
            <output>{vectorGlyphSettings.scale.toFixed(1)}×</output>
          </label>
          {vectorGlyphSettings.enabled && (
            <span className="viewer-vector-count" role="status">
              {vectorGlyphSummary
                ? `${messages.viewer.vectorGlyphCount}: ${vectorGlyphSummary.glyphCount.toLocaleString()} / ${vectorGlyphSummary.sourcePointCount.toLocaleString()}`
                : messages.viewer.vectorGlyphEmpty}
            </span>
          )}
        </div>
      )}
    </div>
  );
});
