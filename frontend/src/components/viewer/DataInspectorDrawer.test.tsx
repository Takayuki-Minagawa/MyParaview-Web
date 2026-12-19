import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import vtkPolyData from "@kitware/vtk.js/Common/DataModel/PolyData";
import vtkPoints from "@kitware/vtk.js/Common/Core/Points";
import vtkCellArray from "@kitware/vtk.js/Common/Core/CellArray";
import vtkDataArray from "@kitware/vtk.js/Common/Core/DataArray";
import { MESSAGES } from "../../i18n";
import { MessagesProvider } from "../../i18n-context";
import {
  readSpreadsheetPage,
  summarizeSpreadsheet,
  type PageQuery,
} from "../../lib/viewer/spreadsheet";
import type { VtkDataSet } from "../../lib/viewer/vtkTypes";
import { DataInspectorDrawer } from "./DataInspectorDrawer";

const en = MESSAGES.en;

function makeOutput(): VtkDataSet {
  const poly = vtkPolyData.newInstance();
  const points = vtkPoints.newInstance();
  points.setData(Float32Array.from([0, 0, 0, 1, 0, 0, 2, 0, 0]), 3);
  poly.setPoints(points);
  poly.setPolys(vtkCellArray.newInstance({ values: Uint32Array.from([3, 0, 1, 2]) }));
  poly.getPointData().addArray(vtkDataArray.newInstance({
    name: "temp",
    numberOfComponents: 1,
    values: Float32Array.from([20, 5, 10]),
  }));
  poly.getCellData().addArray(vtkDataArray.newInstance({
    name: "cid",
    numberOfComponents: 1,
    values: Int32Array.from([99]),
  }));
  return poly as unknown as VtkDataSet;
}

describe("DataInspectorDrawer", () => {
  it("renders point/cell tables, sorts columns, jumps to ID, exports CSV, and shows surface note", () => {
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

    // Sort by temp ascending -> row with temp=5 (ID 1) comes first.
    const tempBtn = screen.getByRole("button", { name: "temp" });
    fireEvent.click(tempBtn);
    const firstRowCells = screen.getAllByRole("row")[1].querySelectorAll("td");
    expect(firstRowCells[0].textContent).toBe("1");
    expect(firstRowCells[4].textContent).toBe("5");

    // Jump to ID 2 resets sort and highlights row 2.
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
});
