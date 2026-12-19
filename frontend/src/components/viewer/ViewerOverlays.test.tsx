import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MESSAGES } from "../../i18n";
import { MessagesProvider } from "../../i18n-context";
import { ViewerOverlays, type ViewerOverlaysProps } from "./ViewerOverlays";

const en = MESSAGES.en;

function renderOverlays(overrides: Partial<ViewerOverlaysProps> = {}) {
  const props: ViewerOverlaysProps = {
    renderable: true,
    url: "/data/sample.vtp",
    datasetType: "PolyData",
    tableReady: true,
    status: "",
    probeEnabled: false,
    probeResult: null,
    onCloseProbe: vi.fn(),
    measurementSettings: { enabled: false, mode: "distance" },
    measurementResult: null,
    copyNotice: null,
    onCopyText: vi.fn(),
    colorBy: { name: "temperature", association: "point" },
    colorRange: [0, 100],
    colorMap: "viridis",
    legendVisible: true,
    ...overrides,
  };
  render(
    <MessagesProvider language="en">
      <ViewerOverlays {...props} />
    </MessagesProvider>,
  );
  return props;
}

describe("ViewerOverlays", () => {
  it("renders legend and copies formatted probe values", () => {
    const props = renderOverlays({
      probeEnabled: true,
      probeResult: {
        displayPosition: [10, 20],
        worldPosition: [1, 2, 3],
        pointId: 5,
        cellId: 2,
        values: [{ association: "point", name: "temperature", value: 42.5 }],
      },
    });

    expect(screen.getByLabelText(en.viewer.colorLegend)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: en.common.copyText }));
    expect(props.onCopyText).toHaveBeenCalledWith(expect.stringContaining("point temperature: 42.5"));
  });

  it("shows empty dataset message when nothing is renderable", () => {
    renderOverlays({ renderable: false, url: null, emptyMessage: "Incomplete PVD" });
    expect(screen.getByText("Incomplete PVD")).toBeTruthy();
  });
});
