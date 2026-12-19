import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MESSAGES } from "../../i18n";
import { MessagesProvider } from "../../i18n-context";
import { ViewerOverlays, type ViewerOverlaysProps } from "./ViewerOverlays";

const en = MESSAGES.en;

function renderOverlays(overrides: Partial<ViewerOverlaysProps> = {}) {
  const props: ViewerOverlaysProps = {
    renderable: true,
    planeToolAvailable: true,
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
  it("renders legend, copies probe values, and closes probe tooltip", () => {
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

    expect(screen.getByRole("region", { name: en.viewer.colorLegend })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: en.common.copyText }));
    expect(props.onCopyText).toHaveBeenCalledWith(expect.stringContaining("point temperature: 42.5"));
    fireEvent.click(screen.getByRole("button", { name: en.common.close }));
    expect(props.onCloseProbe).toHaveBeenCalledTimes(1);
  });

  it("shows component label, log indicator, geometric midpoint, and inverted gradient", () => {
    renderOverlays({
      colorBy: { name: "velocity", association: "point", component: 0 },
      colorRange: [1, 100],
      colorMap: "cool-to-warm",
      colorMapInverted: true,
      logScale: true,
      componentLabel: "X",
    });

    const legend = screen.getByRole("region", { name: en.viewer.colorLegend });
    expect(legend.textContent).toContain("point · velocity (X) [log]");
    expect(legend.textContent).toContain("10.00");
  });

  it("renders measurement hints, values, copy notice, status, and no-scalar probe state", () => {
    const props = renderOverlays({
      status: "Extracted 12 faces",
      copyNotice: en.viewer.resultCopied,
      probeEnabled: true,
      probeResult: {
        displayPosition: [5, 5],
        worldPosition: null,
        pointId: null,
        cellId: null,
        values: [],
      },
      measurementSettings: { enabled: true, mode: "angle" },
      measurementResult: { mode: "angle", value: 45 },
    });

    expect(screen.getByText("Extracted 12 faces")).toBeTruthy();
    expect(screen.getByText(en.viewer.resultCopied)).toBeTruthy();
    expect(screen.getByText(en.viewer.probeNoScalars)).toBeTruthy();
    const copyButtons = screen.getAllByRole("button", { name: en.common.copyText });
    fireEvent.click(copyButtons[copyButtons.length - 1]);
    expect(props.onCopyText).toHaveBeenCalledWith(expect.stringContaining("45.0000 deg"));
  });

  it("hides probe/measurement overlays when plane tools are unavailable and shows fallback messages", () => {
    renderOverlays({
      renderable: false,
      planeToolAvailable: false,
      url: "/data/sample.csv",
      datasetType: "Table",
      tableReady: false,
      probeEnabled: true,
      probeResult: {
        displayPosition: [10, 20],
        worldPosition: [1, 2, 3],
        pointId: 1,
        cellId: null,
        values: [],
      },
      measurementSettings: { enabled: true, mode: "distance" },
    });

    expect(screen.getByText(en.viewer.chooseDistinctColumns)).toBeTruthy();
    expect(screen.queryByText(en.viewer.distanceHint)).toBeNull();
    expect(screen.queryByText(en.viewer.probeNoScalars)).toBeNull();
  });

  it("shows empty dataset and unsupported dataset messages", () => {
    const { rerender } = render(
      <MessagesProvider language="en">
        <ViewerOverlays
          renderable={false}
          planeToolAvailable={false}
          url={null}
          datasetType={null}
          tableReady={true}
          emptyMessage="Incomplete PVD"
          status=""
          probeEnabled={false}
          probeResult={null}
          onCloseProbe={vi.fn()}
          measurementSettings={{ enabled: false, mode: "distance" }}
          measurementResult={null}
          copyNotice={null}
          onCopyText={vi.fn()}
          colorBy={null}
          colorRange={null}
          colorMap="viridis"
          legendVisible={true}
        />
      </MessagesProvider>,
    );
    expect(screen.getByText("Incomplete PVD")).toBeTruthy();

    rerender(
      <MessagesProvider language="en">
        <ViewerOverlays
          renderable={false}
          planeToolAvailable={false}
          url="/data/mesh.cgns"
          datasetType="MultiBlock"
          tableReady={true}
          status=""
          probeEnabled={false}
          probeResult={null}
          onCloseProbe={vi.fn()}
          measurementSettings={{ enabled: false, mode: "distance" }}
          measurementResult={null}
          copyNotice={null}
          onCopyText={vi.fn()}
          colorBy={null}
          colorRange={null}
          colorMap="viridis"
          legendVisible={true}
        />
      </MessagesProvider>,
    );
    expect(screen.getByText(`“MultiBlock” ${en.viewer.unsupportedPrefix}`)).toBeTruthy();
  });
});
