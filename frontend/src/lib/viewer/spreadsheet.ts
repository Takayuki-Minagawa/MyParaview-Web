/** Lazy, bounded Spreadsheet / Data Inspector reader for loaded vtk.js datasets.
 *
 * Reads only the visible page of rows directly from vtkDataArray / vtkPoints
 * typed arrays so large meshes never allocate hundreds of thousands of JS row
 * objects. Sorting is bounded to MAX_SORTABLE_ROWS and CSV export is bounded
 * to MAX_CSV_EXPORT_ROWS with spreadsheet formula-injection neutralization.
 */
import type { VtkAttributes, VtkDataArrayLike, VtkDataSet } from "./vtkTypes";

export type AttributeDomain = "point" | "cell";
export type SortDirection = "asc" | "desc";

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_SPREADSHEET_COLUMNS = 64;
export const MAX_SORTABLE_ROWS = 50_000;
export const MAX_CSV_EXPORT_ROWS = 10_000;

const AXIS_NAMES = ["X", "Y", "Z"] as const;

export interface SpreadsheetColumn {
  key: string;
  label: string;
  kind: "id" | "coord" | "array";
  /** For kind === "coord": 0=X, 1=Y, 2=Z. For kind === "array": -1=Mag, 0..N-1=component. */
  component?: number;
  arrayIndex?: number;
  arrayName?: string;
  numComponents?: number;
}

export interface SpreadsheetSummary {
  pointCount: number;
  cellCount: number;
  pointColumns: SpreadsheetColumn[];
  cellColumns: SpreadsheetColumn[];
  truncatedColumns: boolean;
  isExtractedSurface: boolean;
}

export interface SpreadsheetRow {
  id: number;
  values: Array<number | null>;
}

export interface SpreadsheetPage {
  domain: AttributeDomain;
  totalRows: number;
  page: number;
  pageSize: number;
  totalPages: number;
  sortKey: string | null;
  sortDir: SortDirection;
  sortCapped: boolean;
  columns: SpreadsheetColumn[];
  rows: SpreadsheetRow[];
}

export interface PageQuery {
  domain: AttributeDomain;
  page: number;
  pageSize?: number;
  sortKey?: string | null;
  sortDir?: SortDirection;
}

function nonNegativeInt(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.trunc(value)
    : 0;
}

function clampedInt(value: unknown, fallback: number, min: number, max: number): number {
  const numeric = typeof value === "number" && Number.isFinite(value)
    ? Math.trunc(value)
    : fallback;
  return Math.max(min, Math.min(max, numeric));
}

function validComponentCount(array: VtkDataArrayLike): number {
  const raw = array.getNumberOfComponents?.();
  if (raw === undefined) return 1;
  return Number.isInteger(raw) && raw >= 1 ? raw : 0;
}

function buildColumnsForAttributes(
  attributes: VtkAttributes | null | undefined,
  includeCoords: boolean,
): { columns: SpreadsheetColumn[]; truncated: boolean } {
  const columns: SpreadsheetColumn[] = [{ key: "id", label: "ID", kind: "id" }];
  let truncated = false;

  if (includeCoords) {
    for (let axis = 0; axis < 3; axis += 1) {
      columns.push({
        key: `coord:${axis}`,
        label: AXIS_NAMES[axis],
        kind: "coord",
        component: axis,
      });
    }
  }

  const arrays = attributes?.getArrays?.() ?? [];
  const seenNameCounts = new Map<string, number>();

  for (let arrayIndex = 0; arrayIndex < arrays.length; arrayIndex += 1) {
    const array = arrays[arrayIndex];
    const name = array.getName?.() ?? "";
    const numComponents = validComponentCount(array);
    if (!name || numComponents === 0) continue;

    const occurrence = (seenNameCounts.get(name) ?? 0) + 1;
    seenNameCounts.set(name, occurrence);
    const displayName = occurrence > 1 ? `${name} (#${occurrence})` : name;

    if (numComponents === 1) {
      if (columns.length >= MAX_SPREADSHEET_COLUMNS) {
        truncated = true;
        break;
      }
      columns.push({
        key: `array:${arrayIndex}:0`,
        label: displayName,
        kind: "array",
        arrayIndex,
        arrayName: name,
        component: 0,
        numComponents: 1,
      });
      continue;
    }
    for (let comp = 0; comp < numComponents; comp += 1) {
      if (columns.length >= MAX_SPREADSHEET_COLUMNS) {
        truncated = true;
        break;
      }
      const suffix = numComponents <= 3 ? AXIS_NAMES[comp] : `C${comp}`;
      columns.push({
        key: `array:${arrayIndex}:${comp}`,
        label: `${displayName}[${suffix}]`,
        kind: "array",
        arrayIndex,
        arrayName: name,
        component: comp,
        numComponents,
      });
    }
    if (columns.length >= MAX_SPREADSHEET_COLUMNS) {
      truncated = true;
      break;
    }
    columns.push({
      key: `array:${arrayIndex}:mag`,
      label: `${displayName}[Mag]`,
      kind: "array",
      arrayIndex,
      arrayName: name,
      component: -1,
      numComponents,
    });
  }
  return { columns, truncated };
}

export function summarizeSpreadsheet(
  output: VtkDataSet | null | undefined,
  datasetType?: string | null,
): SpreadsheetSummary | null {
  if (!output) return null;
  const pointCount = nonNegativeInt(output.getNumberOfPoints?.());
  const cellCount = nonNegativeInt(output.getNumberOfCells?.());
  const hasPointCoords = (output.getPoints?.()?.getData?.()?.length ?? 0) >= 3;
  const pointBuilt = buildColumnsForAttributes(output.getPointData?.(), hasPointCoords);
  const cellBuilt = buildColumnsForAttributes(output.getCellData?.(), false);
  const isExtractedSurface =
    datasetType === "UnstructuredGrid"
    || datasetType === "StructuredGrid"
    || datasetType === "RectilinearGrid";
  return {
    pointCount,
    cellCount,
    pointColumns: pointBuilt.columns,
    cellColumns: cellBuilt.columns,
    truncatedColumns: pointBuilt.truncated || cellBuilt.truncated,
    isExtractedSurface,
  };
}

interface ColumnAccessor {
  read: (rowId: number) => number | null;
}

interface IndexedArrayEntry {
  data: ArrayLike<number>;
  numComponents: number;
}

/** Overflow- and underflow-safe Euclidean norm of a vector slice. */
function safeVectorMagnitude(
  data: ArrayLike<number>,
  base: number,
  numComponents: number,
): number | null {
  let maxAbs = 0;
  for (let offset = 0; offset < numComponents; offset += 1) {
    const v = data[base + offset];
    if (!Number.isFinite(v)) return null;
    const abs = Math.abs(v);
    if (abs > maxAbs) maxAbs = abs;
  }
  if (maxAbs === 0) return 0;
  let scaledSumSq = 0;
  for (let offset = 0; offset < numComponents; offset += 1) {
    const scaled = data[base + offset] / maxAbs;
    scaledSumSq += scaled * scaled;
  }
  const mag = maxAbs * Math.sqrt(scaledSumSq);
  return Number.isFinite(mag) ? mag : null;
}

function buildAccessor(
  column: SpreadsheetColumn,
  pointsData: ArrayLike<number> | null,
  arraysByIndex: Map<number, IndexedArrayEntry>,
): ColumnAccessor {
  if (column.kind === "id") {
    return { read: (rowId) => rowId };
  }
  if (column.kind === "coord") {
    const axis = column.component ?? 0;
    return {
      read: (rowId) => {
        if (!pointsData) return null;
        const idx = rowId * 3 + axis;
        if (idx >= pointsData.length) return null;
        const value = pointsData[idx];
        return Number.isFinite(value) ? value : null;
      },
    };
  }
  const entry = column.arrayIndex !== undefined ? arraysByIndex.get(column.arrayIndex) : undefined;
  if (!entry) return { read: () => null };
  const { data, numComponents } = entry;
  const comp = column.component ?? 0;
  if (comp === -1) {
    return {
      read: (rowId) => {
        const base = rowId * numComponents;
        if (base + numComponents > data.length) return null;
        return safeVectorMagnitude(data, base, numComponents);
      },
    };
  }
  return {
    read: (rowId) => {
      const idx = rowId * numComponents + comp;
      if (idx >= data.length) return null;
      const value = data[idx];
      return Number.isFinite(value) ? value : null;
    },
  };
}

function arrayLookup(attributes: VtkAttributes | null | undefined): Map<number, IndexedArrayEntry> {
  const map = new Map<number, IndexedArrayEntry>();
  const arrays = (attributes?.getArrays?.() ?? []) as VtkDataArrayLike[];
  for (let index = 0; index < arrays.length; index += 1) {
    const array = arrays[index];
    const data = array.getData?.();
    const numComponents = validComponentCount(array);
    if (!data || numComponents === 0) continue;
    map.set(index, { data, numComponents });
  }
  return map;
}

function orderedRowIds(
  totalRows: number,
  sortColumn: SpreadsheetColumn | null,
  sortDir: SortDirection,
  pointsData: ArrayLike<number> | null,
  arraysByIndex: Map<number, IndexedArrayEntry>,
): { ids: Int32Array | null; sortCapped: boolean } {
  if (!sortColumn || sortColumn.kind === "id") {
    return { ids: null, sortCapped: false };
  }
  if (totalRows > MAX_SORTABLE_ROWS) {
    return { ids: null, sortCapped: true };
  }
  const accessor = buildAccessor(sortColumn, pointsData, arraysByIndex);
  const values = new Float64Array(totalRows);
  const ids = new Int32Array(totalRows);
  for (let row = 0; row < totalRows; row += 1) {
    ids[row] = row;
    const v = accessor.read(row);
    values[row] = v === null ? Number.NaN : v;
  }
  const sign = sortDir === "desc" ? -1 : 1;
  ids.sort((a, b) => {
    const va = values[a];
    const vb = values[b];
    const aMissing = Number.isNaN(va);
    const bMissing = Number.isNaN(vb);
    if (aMissing && bMissing) return a - b;
    if (aMissing) return 1;
    if (bMissing) return -1;
    if (va === vb) return a - b;
    return (va - vb) * sign;
  });
  return { ids, sortCapped: false };
}

export function readSpreadsheetPage(
  output: VtkDataSet | null | undefined,
  query: PageQuery,
  datasetType?: string | null,
): SpreadsheetPage {
  const pageSize = clampedInt(query.pageSize, DEFAULT_PAGE_SIZE, 1, 200);
  const sortDir: SortDirection = query.sortDir === "desc" ? "desc" : "asc";
  const summary = summarizeSpreadsheet(output, datasetType);
  if (!output || !summary) {
    return {
      domain: query.domain,
      totalRows: 0,
      page: 0,
      pageSize,
      totalPages: 0,
      sortKey: null,
      sortDir,
      sortCapped: false,
      columns: [{ key: "id", label: "ID", kind: "id" }],
      rows: [],
    };
  }
  const totalRows = query.domain === "cell" ? summary.cellCount : summary.pointCount;
  const columns = query.domain === "cell" ? summary.cellColumns : summary.pointColumns;
  const totalPages = totalRows > 0 ? Math.ceil(totalRows / pageSize) : 0;
  const page = totalPages > 0 ? clampedInt(query.page, 0, 0, totalPages - 1) : 0;

  if (totalRows === 0) {
    return {
      domain: query.domain,
      totalRows: 0,
      page: 0,
      pageSize,
      totalPages: 0,
      sortKey: query.sortKey ?? null,
      sortDir,
      sortCapped: false,
      columns,
      rows: [],
    };
  }

  const attributes = query.domain === "cell" ? output.getCellData?.() : output.getPointData?.();
  const pointsData = query.domain === "point" ? (output.getPoints?.()?.getData?.() ?? null) : null;
  const arraysByIndex = arrayLookup(attributes);
  const sortColumn = query.sortKey ? columns.find((col) => col.key === query.sortKey) ?? null : null;
  const { ids: sortedIds, sortCapped } = orderedRowIds(
    totalRows,
    sortColumn,
    sortDir,
    pointsData,
    arraysByIndex,
  );
  const reverseById = sortColumn?.kind === "id" && sortDir === "desc";
  const accessors = columns.map((col) => buildAccessor(col, pointsData, arraysByIndex));

  const start = page * pageSize;
  const end = Math.min(totalRows, start + pageSize);
  const rows: SpreadsheetRow[] = [];
  for (let offset = start; offset < end; offset += 1) {
    const rowId = sortedIds
      ? sortedIds[offset]
      : reverseById
        ? totalRows - 1 - offset
        : offset;
    rows.push({
      id: rowId,
      values: accessors.map((accessor) => accessor.read(rowId)),
    });
  }

  return {
    domain: query.domain,
    totalRows,
    page,
    pageSize,
    totalPages,
    sortKey: sortColumn && !sortCapped ? sortColumn.key : null,
    sortDir,
    sortCapped,
    columns,
    rows,
  };
}

function escapeCsvCell(raw: string): string {
  // Neutralize spreadsheet formula triggers on text headers.
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function spreadsheetToCsv(
  output: VtkDataSet | null | undefined,
  domain: AttributeDomain,
  options: { sortKey?: string | null; sortDir?: SortDirection; maxRows?: number } = {},
): { csv: string; exportedRows: number; totalRows: number; truncated: boolean } {
  const maxRows = clampedInt(options.maxRows, MAX_CSV_EXPORT_ROWS, 1, MAX_CSV_EXPORT_ROWS);
  const summary = summarizeSpreadsheet(output);
  if (!output || !summary) {
    return { csv: "ID\n", exportedRows: 0, totalRows: 0, truncated: false };
  }
  const totalRows = domain === "cell" ? summary.cellCount : summary.pointCount;
  const columns = domain === "cell" ? summary.cellColumns : summary.pointColumns;
  const attributes = domain === "cell" ? output.getCellData?.() : output.getPointData?.();
  const pointsData = domain === "point" ? (output.getPoints?.()?.getData?.() ?? null) : null;
  const arraysByIndex = arrayLookup(attributes);
  const sortDir: SortDirection = options.sortDir === "desc" ? "desc" : "asc";
  const sortColumn = options.sortKey ? columns.find((col) => col.key === options.sortKey) ?? null : null;
  const { ids: sortedIds } = orderedRowIds(totalRows, sortColumn, sortDir, pointsData, arraysByIndex);
  const reverseById = sortColumn?.kind === "id" && sortDir === "desc";
  const accessors = columns.map((col) => buildAccessor(col, pointsData, arraysByIndex));

  const exportedRows = Math.min(totalRows, maxRows);
  const lines: string[] = [columns.map((col) => escapeCsvCell(col.label)).join(",")];
  for (let offset = 0; offset < exportedRows; offset += 1) {
    const rowId = sortedIds
      ? sortedIds[offset]
      : reverseById
        ? totalRows - 1 - offset
        : offset;
    lines.push(
      accessors
        .map((accessor) => {
          const v = accessor.read(rowId);
          return v === null ? "" : String(v);
        })
        .join(","),
    );
  }
  return {
    csv: `${lines.join("\n")}\n`,
    exportedRows,
    totalRows,
    truncated: totalRows > exportedRows,
  };
}
