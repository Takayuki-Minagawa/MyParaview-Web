import { memo, useEffect, useMemo, useState } from "react";
import { useMessages } from "../../i18n-context";
import {
  DEFAULT_PAGE_SIZE,
  MAX_CSV_EXPORT_ROWS,
  MAX_SORTABLE_ROWS,
  type AttributeDomain,
  type PageQuery,
  type SortDirection,
  type SpreadsheetPage,
  type SpreadsheetSummary,
} from "../../lib/viewer/spreadsheet";

export interface DataInspectorDrawerProps {
  open: boolean;
  summary: SpreadsheetSummary | null;
  readPage: (query: PageQuery) => SpreadsheetPage;
  onExportCsv: (domain: AttributeDomain, sortKey: string | null, sortDir: SortDirection) => void;
  onClose: () => void;
}

function formatCellValue(value: number | null, kind: "id" | "coord" | "array"): string {
  if (value === null) return "—";
  if (kind === "id") return String(value);
  if (Number.isInteger(value) && Math.abs(value) < 1e9) return String(value);
  return Number(value.toPrecision(6)).toString();
}

export const DataInspectorDrawer = memo(function DataInspectorDrawer({
  open,
  summary,
  readPage,
  onExportCsv,
  onClose,
}: DataInspectorDrawerProps) {
  const messages = useMessages();
  const [domain, setDomain] = useState<AttributeDomain>("point");
  const [page, setPage] = useState(0);
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<SortDirection>("asc");
  const [jumpDraft, setJumpDraft] = useState("");
  const [highlightedId, setHighlightedId] = useState<number | null>(null);

  // Reset paging/sorting when the underlying loaded scene changes.
  useEffect(() => {
    setPage(0);
    setSortKey(null);
    setSortDir("asc");
    setJumpDraft("");
    setHighlightedId(null);
    if (summary && summary.pointCount === 0 && summary.cellCount > 0) {
      setDomain("cell");
    } else {
      setDomain("point");
    }
  }, [summary]);

  const data = useMemo(() => {
    if (!open || !summary) return null;
    return readPage({
      domain,
      page,
      pageSize: DEFAULT_PAGE_SIZE,
      sortKey,
      sortDir,
    });
  }, [open, summary, readPage, domain, page, sortKey, sortDir]);

  if (!open || !summary || !data) return null;

  const toggleSort = (key: string) => {
    setHighlightedId(null);
    setPage(0);
    if (sortKey !== key) {
      setSortKey(key);
      setSortDir("asc");
    } else if (sortDir === "asc") {
      setSortDir("desc");
    } else {
      setSortKey(null);
      setSortDir("asc");
    }
  };

  const handleDomainChange = (next: AttributeDomain) => {
    setDomain(next);
    setPage(0);
    setSortKey(null);
    setSortDir("asc");
    setJumpDraft("");
    setHighlightedId(null);
  };

  const handleJumpSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = Number(jumpDraft.trim());
    if (!Number.isInteger(parsed) || parsed < 0 || parsed >= data.totalRows) return;
    // Reset sorting to ID ascending so the target row lands on a deterministic page.
    setSortKey(null);
    setSortDir("asc");
    setPage(Math.floor(parsed / data.pageSize));
    setHighlightedId(parsed);
  };

  return (
    <section
      className="data-inspector"
      aria-label={messages.viewer.spreadsheetTitle}
    >
      <div className="data-inspector-header">
        <strong>{messages.viewer.spreadsheetTitle}</strong>
        <div className="segmented" role="group" aria-label={messages.viewer.spreadsheetDomain}>
          <button
            type="button"
            aria-pressed={domain === "point"}
            disabled={summary.pointCount === 0}
            onClick={() => handleDomainChange("point")}
          >
            {messages.viewer.spreadsheetPoints} ({summary.pointCount.toLocaleString()})
          </button>
          <button
            type="button"
            aria-pressed={domain === "cell"}
            disabled={summary.cellCount === 0}
            onClick={() => handleDomainChange("cell")}
          >
            {messages.viewer.spreadsheetCells} ({summary.cellCount.toLocaleString()})
          </button>
        </div>
        <form className="data-inspector-jump" onSubmit={handleJumpSubmit}>
          <label>
            <span className="sr-only">{messages.viewer.spreadsheetJumpToId}</span>
            <input
              type="number"
              min={0}
              max={Math.max(0, data.totalRows - 1)}
              step={1}
              placeholder={messages.viewer.spreadsheetJumpToId}
              aria-label={messages.viewer.spreadsheetJumpToId}
              value={jumpDraft}
              onChange={(event) => setJumpDraft(event.target.value)}
            />
          </label>
          <button type="submit" disabled={data.totalRows === 0}>
            {messages.viewer.spreadsheetJump}
          </button>
        </form>
        <button
          type="button"
          disabled={data.totalRows === 0}
          onClick={() => onExportCsv(domain, data.sortKey, data.sortDir)}
          title={data.totalRows > MAX_CSV_EXPORT_ROWS ? messages.viewer.spreadsheetCsvCapped : undefined}
        >
          {messages.viewer.spreadsheetExportCsv}
        </button>
        <div className="data-inspector-pager" role="group" aria-label={messages.viewer.spreadsheetPagination}>
          <button type="button" disabled={data.page <= 0} onClick={() => setPage(0)}>
            «
          </button>
          <button type="button" disabled={data.page <= 0} onClick={() => setPage(Math.max(0, data.page - 1))}>
            ‹
          </button>
          <span className="muted">
            {data.totalPages > 0 ? `${data.page + 1} / ${data.totalPages}` : "0 / 0"}
          </span>
          <button
            type="button"
            disabled={data.page + 1 >= data.totalPages}
            onClick={() => setPage(Math.min(data.totalPages - 1, data.page + 1))}
          >
            ›
          </button>
          <button
            type="button"
            disabled={data.page + 1 >= data.totalPages}
            onClick={() => setPage(Math.max(0, data.totalPages - 1))}
          >
            »
          </button>
        </div>
        <button
          type="button"
          aria-label={messages.common.close}
          onClick={onClose}
        >
          ×
        </button>
      </div>
      {(summary.isExtractedSurface || data.sortCapped || summary.truncatedColumns) && (
        <div className="data-inspector-notes muted" role="status">
          {summary.isExtractedSurface && <span>{messages.viewer.spreadsheetSurfaceNote}</span>}
          {data.sortCapped && (
            <span>
              {messages.viewer.spreadsheetSortCapped.replace(
                "{limit}",
                MAX_SORTABLE_ROWS.toLocaleString(),
              )}
            </span>
          )}
          {summary.truncatedColumns && <span>{messages.viewer.spreadsheetColumnsCapped}</span>}
        </div>
      )}
      <div className="data-inspector-table-wrap">
        {data.rows.length === 0 ? (
          <p className="muted data-inspector-empty">{messages.viewer.spreadsheetEmpty}</p>
        ) : (
          <table className="data-inspector-table">
            <thead>
              <tr>
                {data.columns.map((column) => {
                  const isSorted = data.sortKey === column.key;
                  const ariaSort = isSorted
                    ? (data.sortDir === "asc" ? "ascending" : "descending")
                    : "none";
                  return (
                    <th key={column.key} scope="col" aria-sort={ariaSort}>
                      <button type="button" onClick={() => toggleSort(column.key)}>
                        {column.label}
                        {isSorted ? (data.sortDir === "asc" ? " ▲" : " ▼") : ""}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row) => (
                <tr
                  key={row.id}
                  className={highlightedId === row.id ? "data-inspector-highlight" : undefined}
                >
                  {row.values.map((value, colIndex) => (
                    <td key={data.columns[colIndex].key}>
                      {formatCellValue(value, data.columns[colIndex].kind)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
});
