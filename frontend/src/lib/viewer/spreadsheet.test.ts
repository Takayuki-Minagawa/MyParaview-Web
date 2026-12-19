import { describe, expect, it } from "vitest";
import vtkPolyData from "@kitware/vtk.js/Common/DataModel/PolyData";
import vtkPoints from "@kitware/vtk.js/Common/Core/Points";
import vtkCellArray from "@kitware/vtk.js/Common/Core/CellArray";
import vtkDataArray from "@kitware/vtk.js/Common/Core/DataArray";
import {
  MAX_SORTABLE_ROWS,
  MAX_SPREADSHEET_COLUMNS,
  readSpreadsheetPage,
  spreadsheetToCsv,
  summarizeSpreadsheet,
} from "./spreadsheet";
import type { VtkDataSet } from "./vtkTypes";

function makeSampleDataSet(): VtkDataSet {
  const poly = vtkPolyData.newInstance();
  const points = vtkPoints.newInstance();
  points.setData(Float32Array.from([
    0, 0, 0,
    1, 2, 3,
    4, 5, 6,
  ]), 3);
  poly.setPoints(points);
  poly.setPolys(vtkCellArray.newInstance({ values: Uint32Array.from([3, 0, 1, 2]) }));
  poly.getPointData().addArray(vtkDataArray.newInstance({
    name: "temperature",
    numberOfComponents: 1,
    values: Float32Array.from([30, Number.NaN, 10]),
  }));
  poly.getPointData().addArray(vtkDataArray.newInstance({
    name: "velocity",
    numberOfComponents: 3,
    values: Float32Array.from([
      3, 4, 0,
      0, 0, 5,
      1, 0, 0,
    ]),
  }));
  poly.getCellData().addArray(vtkDataArray.newInstance({
    name: "=region",
    numberOfComponents: 1,
    values: Int32Array.from([7]),
  }));
  return poly as unknown as VtkDataSet;
}

describe("spreadsheet data inspector", () => {
  it("summarizes point coordinates, expanded vector columns, and extracted-surface flag", () => {
    const ds = makeSampleDataSet();
    const summary = summarizeSpreadsheet(ds, "UnstructuredGrid");
    expect(summary).not.toBeNull();
    expect(summary!.pointCount).toBe(3);
    expect(summary!.cellCount).toBe(1);
    expect(summary!.isExtractedSurface).toBe(true);
    expect(summary!.pointColumns.map((col) => col.label)).toEqual([
      "ID", "X", "Y", "Z", "temperature", "velocity[X]", "velocity[Y]", "velocity[Z]", "velocity[Mag]",
    ]);
    expect(summary!.cellColumns.map((col) => col.label)).toEqual(["ID", "=region"]);

    const polySummary = summarizeSpreadsheet(ds, "PolyData");
    expect(polySummary!.isExtractedSurface).toBe(false);
  });

  it("pages rows lazily and sorts ascending/descending with NaN last", () => {
    const ds = makeSampleDataSet();
    const asc = readSpreadsheetPage(ds, {
      domain: "point",
      page: 0,
      pageSize: 2,
      sortKey: "array:temperature:0",
      sortDir: "asc",
    });
    expect(asc.totalRows).toBe(3);
    expect(asc.totalPages).toBe(2);
    expect(asc.rows.map((row) => row.id)).toEqual([2, 0]);
    expect(asc.rows[0].values[4]).toBe(10);
    // Point 0 velocity = (3, 4, 0) -> Mag = 5
    expect(asc.rows[1].values[8]).toBeCloseTo(5, 6);

    const page2 = readSpreadsheetPage(ds, {
      domain: "point",
      page: 1,
      pageSize: 2,
      sortKey: "array:temperature:0",
      sortDir: "asc",
    });
    expect(page2.rows.map((row) => row.id)).toEqual([1]);
    expect(page2.rows[0].values[4]).toBeNull();

    const descId = readSpreadsheetPage(ds, {
      domain: "point",
      page: 0,
      pageSize: 10,
      sortKey: "id",
      sortDir: "desc",
    });
    expect(descId.rows.map((row) => row.id)).toEqual([2, 1, 0]);
  });

  it("caps sorting above MAX_SORTABLE_ROWS and caps column count at MAX_SPREADSHEET_COLUMNS", () => {
    const huge = {
      getNumberOfPoints: () => MAX_SORTABLE_ROWS + 1,
      getNumberOfCells: () => 0,
      getPointData: () => ({
        getArrays: () => Array.from({ length: MAX_SPREADSHEET_COLUMNS + 5 }, (_, index) => ({
          getName: () => `a${index}`,
          getNumberOfComponents: () => 1,
          getData: () => new Float32Array(0),
        })),
      }),
      getCellData: () => ({ getArrays: () => [] }),
    } as unknown as VtkDataSet;

    const summary = summarizeSpreadsheet(huge);
    expect(summary!.pointColumns).toHaveLength(MAX_SPREADSHEET_COLUMNS);
    expect(summary!.truncatedColumns).toBe(true);

    const page = readSpreadsheetPage(huge, {
      domain: "point",
      page: 0,
      pageSize: 5,
      sortKey: "array:a0:0",
      sortDir: "asc",
    });
    expect(page.sortCapped).toBe(true);
    expect(page.sortKey).toBeNull();
    expect(page.rows.map((row) => row.id)).toEqual([0, 1, 2, 3, 4]);
  });

  it("exports CSV with formula-injection neutralization and row cap", () => {
    const ds = makeSampleDataSet();
    const cellCsv = spreadsheetToCsv(ds, "cell");
    expect(cellCsv.csv).toBe("ID,'=region\n0,7\n");
    expect(cellCsv.truncated).toBe(false);

    const pointCsv = spreadsheetToCsv(ds, "point", { maxRows: 2 });
    expect(pointCsv.exportedRows).toBe(2);
    expect(pointCsv.totalRows).toBe(3);
    expect(pointCsv.truncated).toBe(true);
  });
});
