import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MESSAGES } from "../../i18n";
import { MessagesProvider } from "../../i18n-context";
import { ViewerToolbars, type ViewerToolbarsProps } from "./ViewerToolbars";

const en = MESSAGES.en;

function renderToolbars(overrides: Partial<ViewerToolbarsProps> = {}) {
  const props: ViewerToolbarsProps = {
    renderable: true,
    planeToolAvailable: true,
    parallelProjection: false,
    onToggleProjection: vi.fn(),
    onCameraPreset: vi.fn(),
    probeEnabled: false,
    onToggleProbe: vi.fn(),
    planeSettings: { enabled: false, mode: "clip", axis: "X", inverted: false },
    onSelectPlaneMode: vi.fn(),
    onPlaneAxis: vi.fn(),
    onPlaneFlip: vi.fn(),
    onPlaneReset: vi.fn(),
    planeDraft: { origin: ["0", "0", "0"], normal: ["1", "0", "0"] },
    onPlaneDraftChange: vi.fn(),
    planeDraftInvalid: false,
    onApplyPlaneDraft: vi.fn(),
    measurementSettings: { enabled: false, mode: "distance" },
    onSelectMeasurementMode: vi.fn(),
    onMeasurementReset: vi.fn(),
    vectorArrays: ["velocity", "force"],
    vectorGlyphSettings: { enabled: false, arrayName: "velocity", scale: 1 },
    onVectorGlyphSettingsChange: vi.fn(),
    vectorGlyphSummary: null,
    ...overrides,
  };
  render(
    <MessagesProvider language="en">
      <ViewerToolbars {...props} />
    </MessagesProvider>,
  );
  return props;
}

describe("ViewerToolbars", () => {
  it("invokes camera, plane, measurement, probe, and vector toolbar callbacks", () => {
    const props = renderToolbars({
      planeSettings: { enabled: true, mode: "clip", axis: "X", inverted: false },
      planeDraftInvalid: true,
      measurementSettings: { enabled: true, mode: "distance" },
      vectorGlyphSettings: { enabled: true, arrayName: "velocity", scale: 1.5 },
      vectorGlyphSummary: { glyphCount: 100, sourcePointCount: 250 },
    });

    fireEvent.click(screen.getByRole("button", { name: en.viewer.parallelProjection }));
    expect(props.onToggleProjection).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: en.viewer.front }));
    expect(props.onCameraPreset).toHaveBeenCalledWith("front");

    fireEvent.click(screen.getByRole("button", { name: en.viewer.probe }));
    expect(props.onToggleProbe).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: en.viewer.clientSlice }));
    expect(props.onSelectPlaneMode).toHaveBeenCalledWith("slice");

    fireEvent.click(screen.getByRole("button", { name: `${en.viewer.planeNormal} Y` }));
    expect(props.onPlaneAxis).toHaveBeenCalledWith("Y");

    fireEvent.click(screen.getByRole("button", { name: en.viewer.planeFlip }));
    expect(props.onPlaneFlip).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: en.viewer.planeReset }));
    expect(props.onPlaneReset).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: en.viewer.measureAngle }));
    expect(props.onSelectMeasurementMode).toHaveBeenCalledWith("angle");

    fireEvent.click(screen.getByRole("button", { name: en.viewer.measureReset }));
    expect(props.onMeasurementReset).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText(`${en.plane.origin} X`), { target: { value: "2.5" } });
    expect(props.onPlaneDraftChange).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert").textContent).toBe(en.plane.invalid);

    fireEvent.click(screen.getByRole("button", { name: en.common.apply }));
    expect(props.onApplyPlaneDraft).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: en.viewer.vectorGlyphToggle }));
    fireEvent.change(screen.getByLabelText(en.viewer.vectorArray), { target: { value: "force" } });
    fireEvent.change(screen.getByLabelText(en.viewer.vectorScale), { target: { value: "2.0" } });
    expect(props.onVectorGlyphSettingsChange).toHaveBeenCalledTimes(3);
    expect(screen.getByText(/100 \/ 250/)).toBeTruthy();
  });

  it("hides toolbars when not renderable or plane tools are unavailable", () => {
    renderToolbars({ renderable: false, planeToolAvailable: false });
    expect(screen.queryAllByRole("toolbar")).toHaveLength(0);
  });
});
