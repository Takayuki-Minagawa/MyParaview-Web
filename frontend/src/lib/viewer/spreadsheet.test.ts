import { describe, expect, it } from "vitest";
import vtkImageData from "@kitware/vtk.js/Common/DataModel/ImageData";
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

  it("supports vtkImageData without explicit points array", () => {
    const image = vtkImageData.newInstance();
    image.setDimensions(2, 2, 1);
    image.getPointData().addArray(vtkDataArray.newInstance({
      name: "density",
      numberOfComponents: 1,
      values: Float32Array.from([1, 2, 3, 4]),
    }));
    const ds = image as unknown as VtkDataSet;
    const summary = summarizeSpreadsheet(ds, "ImageData");
    expect(summary!.pointCount).toBe(4);
    expect(summary!.pointColumns.map((col) => col.label)).toEqual(["ID", "density"]);

    const page = readSpreadsheetPage(ds, { domain: "point", page: 0 }, "ImageData");
    expect(page.rows.map((row) => row.values)).toEqual([[0, 1], [1, 2], [2, 3], [3, 4]]);
  });

  it("pages rows lazily and sorts ascending/descending with NaN last", () => {
    const ds = makeSampleDataSet();
    const asc = readSpreadsheetPage(ds, {
      domain: "point",
      page: 0,
      pageSize: 2,
      sortKey: "array:0:0",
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
      sortKey: "array:0:0",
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

  it("computes overflow/underflow-safe vector magnitudes and handles duplicate/zero-component arrays", () => {
    const customDs = {
      getNumberOfPoints: () => 3,
      getNumberOfCells: () => 0,
      getPointData: () => ({
        getArrays: () => [
          {
            getName: () => "dup",
            getNumberOfComponents: () => 1,
            getData: () => Float64Array.from([1, 2, 3]),
          },
          {
            getName: () => "dup",
            getNumberOfComponents: () => 1,
            getData: () => Float64Array.from([10, 20, 30]),
          },
          {
            getName: () => "brokenZero",
            getNumberOfComponents: () => 0,
            getData: () => Float64Array.from([]),
          },
          {
            getName: () => "brokenNan",
            getNumberOfComponents: () => Number.NaN,
            getData: () => Float64Array.from([]),
          },
          {
            getName: () => "extreme",
            getNumberOfComponents: () => 3,
            getData: () => Float64Array.from([
              1e200, 1e200, 0,
              1e-200, 1e-200, 0,
              1, Number.NaN, 0,
            ]),
          },
        ],
      }),
      getCellData: () => ({ getArrays: () => [] }),
    } as unknown as VtkDataSet;

    const summary = summarizeSpreadsheet(customDs);
    const keys = summary!.pointColumns.map((col) => col.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(summary!.pointColumns.map((col) => col.label)).toEqual([
      "ID", "dup", "dup (#2)", "extreme[X]", "extreme[Y]", "extreme[Z]", "extreme[Mag]",
    ]);

    const page = readSpreadsheetPage(customDs, { domain: "point", page: Number.NaN, pageSize: Number.NaN });
    expect(page.page).toBe(0);
    // Duplicate arrays keep distinct values instead of overwriting each other.
    expect(page.rows[0].values[1]).toBe(1);
    expect(page.rows[0].values[2]).toBe(10);
    // Large and tiny vector magnitudes neither overflow nor underflow.
    expect(page.rows[0].values[6]).toBeCloseTo(Math.SQRT2 * 1e200, -190);
    expect(page.rows[1].values[6]).toBeGreaterThan(0);
    expect(page.rows[1].values[6]! / 1e-200).toBeCloseTo(Math.SQRT2, 6);
    // Vector containing NaN yields null magnitude.
    expect(page.rows[2].values[6]).toBeNull();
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
      sortKey: "array:0:0",
      sortDir: "asc",
    });
    expect(page.sortCapped).toBe(true);
    expect(page.sortKey).toBeNull();
    expect(page.rows.map((row) => row.id)).toEqual([0, 1, 2, 3, 4]);
  });

  it("exports CSV with formula-injection neutralization, desc ID sort, and safe NaN maxRows", () => {
    const ds = makeSampleDataSet();
    const cellCsv = spreadsheetToCsv(ds, "cell");
    expect(cellCsv.csv).toBe("ID,'=region\n0,7\n");
    expect(cellCsv.truncated).toBe(false);

    const descCsv = spreadsheetToCsv(ds, "point", {
      sortKey: "id",
      sortDir: "desc",
      maxRows: Number.NaN,
    });
    expect(descCsv.exportedRows).toBe(3);
    const ids = descCsv.csv.trim().split("\n").slice(1).map((line) => line.split(",")[0]);
    expect(ids).toEqual(["2", "1", "0"]);

    const cappedCsv = spreadsheetToCsv(ds, "point", { maxRows: 2 });
    expect(cappedCsv.exportedRows).toBe(2);
    expect(cappedCsv.totalRows).toBe(3);
    expect(cappedCsv.truncated).toBe(true);
  });
});
