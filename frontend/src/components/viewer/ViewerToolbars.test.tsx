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
    vectorArrays: ["velocity"],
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
  it("invokes camera, plane, probe, and vector toolbar callbacks", () => {
    const props = renderToolbars({
      planeSettings: { enabled: true, mode: "clip", axis: "X", inverted: false },
    });

    fireEvent.click(screen.getByRole("button", { name: en.viewer.parallelProjection }));
    expect(props.onToggleProjection).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: en.viewer.front }));
    expect(props.onCameraPreset).toHaveBeenCalledWith("front");

    fireEvent.click(screen.getByRole("button", { name: en.viewer.probe }));
    expect(props.onToggleProbe).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: en.common.apply }));
    expect(props.onApplyPlaneDraft).toHaveBeenCalledTimes(1);
  });
});
