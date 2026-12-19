import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import vtkPolyData from "@kitware/vtk.js/Common/DataModel/PolyData";
import vtkPoints from "@kitware/vtk.js/Common/Core/Points";
import vtkCellArray from "@kitware/vtk.js/Common/Core/CellArray";
import vtkDataArray from "@kitware/vtk.js/Common/Core/DataArray";
import { MESSAGES } from "../../i18n";
import { MessagesProvider } from "../../i18n-context";
import {
  DEFAULT_PAGE_SIZE,
  readSpreadsheetPage,
  summarizeSpreadsheet,
  type PageQuery,
} from "../../lib/viewer/spreadsheet";
import type { VtkDataSet } from "../../lib/viewer/vtkTypes";
import { DataInspectorDrawer } from "./DataInspectorDrawer";

const en = MESSAGES.en;

function makeOutput(pointCount = 3): VtkDataSet {
  const poly = vtkPolyData.newInstance();
  const points = vtkPoints.newInstance();
  const coords = new Float32Array(pointCount * 3);
  const temps = new Float32Array(pointCount);
  for (let i = 0; i < pointCount; i += 1) {
    coords[i * 3] = i;
    temps[i] = i === 1 ? 5 : i === 0 ? 20 : 10 + i;
  }
  points.setData(coords, 3);
  poly.setPoints(points);
  if (pointCount >= 3) {
    poly.setPolys(vtkCellArray.newInstance({ values: Uint32Array.from([3, 0, 1, 2]) }));
  }
  poly.getPointData().addArray(vtkDataArray.newInstance({
    name: "temp",
    numberOfComponents: 1,
    values: temps,
  }));
  poly.getCellData().addArray(vtkDataArray.newInstance({
    name: "cid",
    numberOfComponents: 1,
    values: Int32Array.from([99]),
  }));
  return poly as unknown as VtkDataSet;
}

describe("DataInspectorDrawer", () => {
  it("renders point/cell tables, cycles sort, handles jump validation, exports CSV, and shows surface note", () => {
    const output = makeOutput();
    const summary = summarizeSpreadsheet(output, "UnstructuredGrid");
    const onExportCsv = vi.fn();
    const onClose = vi.fn();
    const readPage = (query: PageQuery) => readSpreadsheetPage(output, query, "UnstructuredGrid");

    render(
      <MessagesProvider language="en">
        <DataInspectorDrawer
          open={true}
          summary={summary}
          readPage={readPage}
          onExportCsv={onExportCsv}
          onClose={onClose}
        />
      </MessagesProvider>,
    );

    expect(screen.getByRole("region", { name: en.viewer.spreadsheetTitle })).toBeTruthy();
    expect(screen.getByText(en.viewer.spreadsheetSurfaceNote)).toBeTruthy();

    // Sort cycle: asc -> desc -> none
    const tempBtn = screen.getByRole("button", { name: "temp" });
    fireEvent.click(tempBtn);
    expect(screen.getAllByRole("row")[1].querySelectorAll("td")[0].textContent).toBe("1");

    // Empty jump submission must NOT clear active sort or jump to row 0.
    const jumpForm = screen.getByLabelText(en.viewer.spreadsheetJumpToId).closest("form")!;
    fireEvent.submit(jumpForm);
    expect(screen.getAllByRole("row")[1].querySelectorAll("td")[0].textContent).toBe("1");

    // Out-of-range jump submission is also ignored.
    fireEvent.change(screen.getByLabelText(en.viewer.spreadsheetJumpToId), { target: { value: "999" } });
    fireEvent.submit(jumpForm);
    expect(screen.getAllByRole("row")[1].querySelectorAll("td")[0].textContent).toBe("1");

    // Continue sort cycle: desc then none
    fireEvent.click(screen.getByRole("button", { name: /temp/ }));
    expect(screen.getAllByRole("row")[1].querySelectorAll("td")[0].textContent).toBe("0");
    fireEvent.click(screen.getByRole("button", { name: /temp/ }));
    expect(screen.getAllByRole("row")[1].querySelectorAll("td")[0].textContent).toBe("0");

    // Valid jump to ID 2 highlights row 2.
    fireEvent.change(screen.getByLabelText(en.viewer.spreadsheetJumpToId), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: en.viewer.spreadsheetJump }));
    expect(screen.getAllByRole("row")[3].className).toContain("data-inspector-highlight");

    // Export CSV
    fireEvent.click(screen.getByRole("button", { name: en.viewer.spreadsheetExportCsv }));
    expect(onExportCsv).toHaveBeenCalledWith("point", null, "asc");

    // Switch to Cells tab
    fireEvent.click(screen.getByRole("button", { name: /Cells \(1\)/ }));
    expect(screen.getByText("99")).toBeTruthy();

    // Close drawer
    fireEvent.click(screen.getByRole("button", { name: en.common.close }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("supports accessible pagination and resets synchronously when summary changes", () => {
    const big = makeOutput(DEFAULT_PAGE_SIZE + 5);
    const bigSummary = summarizeSpreadsheet(big, "PolyData");
    const cellOnlyDs = {
      getNumberOfPoints: () => 0,
      getNumberOfCells: () => 1,
      getPointData: () => ({ getArrays: () => [] }),
      getCellData: () => ({
        getArrays: () => [{
          getName: () => "mat",
          getNumberOfComponents: () => 1,
          getData: () => Int32Array.from([42]),
        }],
      }),
    } as unknown as VtkDataSet;
    const cellOnlySummary = summarizeSpreadsheet(cellOnlyDs, "PolyData");
    const readBig = vi.fn((q: PageQuery) => readSpreadsheetPage(big, q, "PolyData"));
    const readCellOnly = vi.fn((q: PageQuery) => readSpreadsheetPage(cellOnlyDs, q, "PolyData"));

    const { rerender } = render(
      <MessagesProvider language="en">
        <DataInspectorDrawer
          open={true}
          summary={bigSummary}
          readPage={readBig}
          onExportCsv={vi.fn()}
          onClose={vi.fn()}
        />
      </MessagesProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: en.viewer.spreadsheetNextPage }));
    expect(screen.getByText("2 / 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: en.viewer.spreadsheetFirstPage }));
    expect(screen.getByText("1 / 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: en.viewer.spreadsheetLastPage }));
    expect(screen.getByText("2 / 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: en.viewer.spreadsheetPrevPage }));
    expect(screen.getByText("1 / 2")).toBeTruthy();

    // Switching to a cell-only summary must immediately query domain="cell", page=0 with no stale frame.
    rerender(
      <MessagesProvider language="en">
        <DataInspectorDrawer
          open={true}
          summary={cellOnlySummary}
          readPage={readCellOnly}
          onExportCsv={vi.fn()}
          onClose={vi.fn()}
        />
      </MessagesProvider>,
    );
    expect(readCellOnly).toHaveBeenCalledWith(expect.objectContaining({
      domain: "cell",
      page: 0,
      sortKey: null,
    }));
    expect(screen.getByText("42")).toBeTruthy();
  });
});
