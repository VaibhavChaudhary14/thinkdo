"use client";

import * as React from "react";
import * as XLSX from "xlsx";
import {
  Download,
  Plus,
  Table2,
  Trash2,
  Upload,
  Check,
  Loader2,
  Copy,
} from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/workspace-provider";
import { Button, Card, Input } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import type { ProjectSheet } from "@/types/database";

function colIndexToLetter(idx: number): string {
  let s = "";
  let n = idx;
  while (n >= 0) {
    s = String.fromCharCode((n % 26) + 65) + s;
    n = Math.floor(n / 26) - 1;
  }
  return s;
}

function letterToColIndex(letters: string): number {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function evaluateCell(raw: string, rows: string[][]): string {
  const val = (raw ?? "").trim();
  if (!val.startsWith("=")) return raw ?? "";

  const expr = val.slice(1).trim().toUpperCase();
  const rangeMatch = expr.match(
    /^(SUM|AVG|AVERAGE|MIN|MAX|COUNT)\(([A-Z]+)(\d+):([A-Z]+)(\d+)\)$/
  );
  if (rangeMatch) {
    const [, fn, c1, r1, c2, r2] = rangeMatch;
    const colStart = Math.min(letterToColIndex(c1), letterToColIndex(c2));
    const colEnd = Math.max(letterToColIndex(c1), letterToColIndex(c2));
    const rowStart = Math.max(0, Math.min(Number(r1), Number(r2)) - 1);
    const rowEnd = Math.max(rowStart, Math.max(Number(r1), Number(r2)) - 1);

    const nums: number[] = [];
    for (let r = rowStart; r <= rowEnd; r++) {
      for (let c = colStart; c <= colEnd; c++) {
        const cellVal = rows[r]?.[c] ?? "";
        const num = Number(String(cellVal).replace(/[₹$,\s]/g, ""));
        if (cellVal !== "" && !Number.isNaN(num)) nums.push(num);
      }
    }
    if (fn === "COUNT") return String(nums.length);
    if (nums.length === 0) return "0";
    if (fn === "SUM") return String(Math.round(nums.reduce((a, b) => a + b, 0) * 100) / 100);
    if (fn === "AVG" || fn === "AVERAGE")
      return String(Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100);
    if (fn === "MIN") return String(Math.min(...nums));
    if (fn === "MAX") return String(Math.max(...nums));
  }

  // Simple cell-reference math like =B1+B2 or =C2*D2
  const refResolved = expr.replace(/([A-Z]+)(\d+)/g, (_, c, r) => {
    const ci = letterToColIndex(c);
    const ri = Number(r) - 1;
    const rawRef = rows[ri]?.[ci] ?? "0";
    const num = Number(String(rawRef).replace(/[₹$,\s]/g, ""));
    return Number.isNaN(num) ? "0" : String(num);
  });

  if (/^[\d\s+\-*/().]+$/.test(refResolved)) {
    try {
      const result = Function(`"use strict"; return (${refResolved});`)() as number;
      if (typeof result === "number" && Number.isFinite(result)) {
        return String(Math.round(result * 100) / 100);
      }
    } catch {
      return "#ERR";
    }
  }

  return "#ERR";
}

function parseCsv(text: string): { columns: string[]; rows: string[][] } {
  const parsed: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (ch === '"') {
      if (inQuotes && next === '"') {
        cell += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      row.push(cell);
      cell = "";
    } else if ((ch === "\n" || (ch === "\r" && next === "\n")) && !inQuotes) {
      if (ch === "\r") i++;
      row.push(cell);
      if (row.some((c) => c.trim().length > 0)) parsed.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    parsed.push(row);
  }

  if (parsed.length === 0) {
    return {
      columns: ["Item", "Owner", "Status", "Amount"],
      rows: [["", "", "", ""]],
    };
  }
  const columns = parsed[0].map((c, i) => c.trim() || `Column ${colIndexToLetter(i)}`);
  const rows = parsed.slice(1).map((r) => columns.map((_, ci) => r[ci] ?? ""));
  return { columns, rows: rows.length > 0 ? rows : [columns.map(() => "")] };
}

function toCsv(columns: string[], rows: string[][]): string {
  const esc = (v: string) =>
    /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  const header = columns.map(esc).join(",");
  const body = rows.map((r) => columns.map((_, i) => esc(r[i] ?? "")).join(","));
  return [header, ...body].join("\n");
}

function isNumericDisplay(val: string): boolean {
  return /^[-+]?[₹$€£]?\s*\d[\d,]*(\.\d+)?%?$/.test(val.trim());
}

async function parseSpreadsheetFile(
  file: File
): Promise<Array<{ name: string; columns: string[]; rows: string[][] }>> {
  const baseName = file.name.replace(/\.(csv|xlsx|xls)$/i, "").slice(0, 60) || "Imported Sheet";
  const isCsv = /\.csv$/i.test(file.name) || file.type === "text/csv";

  if (isCsv) {
    const text = await file.text();
    const { columns, rows } = parseCsv(text);
    return [{ name: baseName, columns, rows }];
  }

  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, {
    type: "array",
    cellDates: true,
    cellNF: true,
    cellStyles: true,
  });

  const results: Array<{ name: string; columns: string[]; rows: string[][] }> = [];
  const multiTab = wb.SheetNames.length > 1;

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;

    // raw: false uses SheetJS formatted display text (dates, currency, %, numbers) just like Google Sheets
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      raw: false,
      defval: "",
      blankrows: true,
    });

    // Trim trailing completely-empty rows
    while (
      matrix.length > 0 &&
      matrix[matrix.length - 1].every((c) => String(c ?? "").trim() === "")
    ) {
      matrix.pop();
    }

    if (matrix.length === 0) {
      if (wb.SheetNames.length === 1) {
        results.push({
          name: baseName,
          columns: ["Item", "Owner", "Status", "Amount"],
          rows: [["", "", "", ""]],
        });
      }
      continue;
    }

    const maxCols = Math.max(1, ...matrix.map((r) => r.length));
    // Trim trailing completely-empty columns
    let lastNonEmptyCol = maxCols - 1;
    while (
      lastNonEmptyCol > 0 &&
      matrix.every((r) => String(r[lastNonEmptyCol] ?? "").trim() === "")
    ) {
      lastNonEmptyCol--;
    }
    const colCount = lastNonEmptyCol + 1;

    const headerRow = matrix[0] ?? [];
    const columns = Array.from({ length: colCount }, (_, i) => {
      const val = String(headerRow[i] ?? "").trim();
      return val || `Column ${colIndexToLetter(i)}`;
    });

    const dataRows = matrix.slice(1).map((r) =>
      Array.from({ length: colCount }, (_, ci) => String(r[ci] ?? ""))
    );

    const title = multiTab
      ? `${baseName} · ${sheetName}`.slice(0, 80)
      : baseName;

    results.push({
      name: title,
      columns,
      rows: dataRows.length > 0 ? dataRows : [columns.map(() => "")],
    });
  }

  return results;
}

export function SpreadsheetView({ projectId }: { projectId: string }) {
  const supabase = React.useMemo(() => createClient(), []);
  const { profile } = useWorkspace();

  const [sheets, setSheets] = React.useState<ProjectSheet[]>([]);
  const [activeSheetId, setActiveSheetId] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [savingState, setSavingState] = React.useState<"idle" | "saving" | "saved">("idle");
  const [editingCell, setEditingCell] = React.useState<{ r: number; c: number } | null>(null);
  const [newSheetName, setNewSheetName] = React.useState("");
  const [creating, setCreating] = React.useState(false);

  const saveTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadSheets = React.useCallback(async () => {
    const { data } = await supabase
      .from("project_sheets")
      .select("*")
      .eq("project_id", projectId)
      .order("created_at", { ascending: true });
    const list = (data ?? []) as ProjectSheet[];
    setSheets(list);
    setActiveSheetId((prev) =>
      prev && list.some((s) => s.id === prev) ? prev : list[0]?.id ?? null
    );
    setLoading(false);
  }, [supabase, projectId]);

  React.useEffect(() => {
    void loadSheets();
  }, [loadSheets]);

  // Live collaborative updates from teammates
  React.useEffect(() => {
    const channel = supabase
      .channel(`sheets-${projectId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "project_sheets",
          filter: `project_id=eq.${projectId}`,
        },
        () => {
          void loadSheets();
        }
      )
      .subscribe();
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      void supabase.removeChannel(channel);
    };
  }, [supabase, projectId, loadSheets]);

  const activeSheet = sheets.find((s) => s.id === activeSheetId) ?? null;

  const scheduleSave = (sheetId: string, columns: string[], rows: string[][], name?: string) => {
    setSavingState("saving");
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(async () => {
      const payload: Record<string, unknown> = {
        columns,
        rows,
        updated_by: profile.id,
      };
      if (name !== undefined) payload.name = name;
      const { error } = await supabase
        .from("project_sheets")
        .update(payload)
        .eq("id", sheetId);
      if (error) {
        toast.error(error.message);
        setSavingState("idle");
        return;
      }
      setSavingState("saved");
    }, 350);
  };

  const updateActiveSheetLocal = (nextCols: string[], nextRows: string[][], nextName?: string) => {
    if (!activeSheet) return;
    setSheets((prev) =>
      prev.map((s) =>
        s.id === activeSheet.id
          ? { ...s, columns: nextCols, rows: nextRows, name: nextName ?? s.name }
          : s
      )
    );
    scheduleSave(activeSheet.id, nextCols, nextRows, nextName);
  };

  const handleCreateSheet = async (e: React.FormEvent) => {
    e.preventDefault();
    const label = newSheetName.trim() || `Sheet ${sheets.length + 1}`;
    setCreating(true);
    try {
      const defaultCols = ["Item", "Owner", "Status", "Notes", "Amount"];
      const defaultRows = [
        ["", "", "", "", ""],
        ["", "", "", "", ""],
        ["", "", "", "", ""],
        ["", "", "", "", ""],
      ];
      const { data, error } = await supabase
        .from("project_sheets")
        .insert({
          team_id: profile.team_id,
          project_id: projectId,
          name: label,
          columns: defaultCols,
          rows: defaultRows,
          created_by: profile.id,
          updated_by: profile.id,
        })
        .select("*")
        .single();
      if (error || !data) {
        toast.error(error?.message || "Could not create sheet.");
        return;
      }
      const created = data as ProjectSheet;
      setSheets((prev) => [...prev, created]);
      setActiveSheetId(created.id);
      setNewSheetName("");
      toast.success(`Sheet "${label}" created.`);
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteSheet = async () => {
    if (!activeSheet) return;
    if (!window.confirm(`Delete spreadsheet "${activeSheet.name}"?`)) return;
    const { error } = await supabase.from("project_sheets").delete().eq("id", activeSheet.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    const rest = sheets.filter((s) => s.id !== activeSheet.id);
    setSheets(rest);
    setActiveSheetId(rest[0]?.id ?? null);
    toast.success("Spreadsheet deleted.");
  };

  const handleImportSpreadsheet = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    try {
      const createdSheets: ProjectSheet[] = [];
      let totalRows = 0;

      for (const file of files) {
        const parsedSheets = await parseSpreadsheetFile(file);
        if (parsedSheets.length === 0) {
          toast.error(`"${file.name}" had no readable data.`);
          continue;
        }
        for (const sheet of parsedSheets) {
          const { data, error } = await supabase
            .from("project_sheets")
            .insert({
              team_id: profile.team_id,
              project_id: projectId,
              name: sheet.name,
              columns: sheet.columns,
              rows: sheet.rows,
              created_by: profile.id,
              updated_by: profile.id,
            })
            .select("*")
            .single();
          if (error || !data) {
            toast.error(`${sheet.name}: ${error?.message || "Import failed."}`);
            continue;
          }
          createdSheets.push(data as ProjectSheet);
          totalRows += sheet.rows.length;
        }
      }

      if (createdSheets.length > 0) {
        setSheets((prev) => [...prev, ...createdSheets]);
        setActiveSheetId(createdSheets[createdSheets.length - 1].id);
        toast.success(
          createdSheets.length === 1
            ? `Imported "${createdSheets[0].name}" (${totalRows} rows).`
            : `Imported ${createdSheets.length} sheets (${totalRows} rows).`
        );
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to parse spreadsheet file.");
    } finally {
      e.target.value = "";
    }
  };

  const handleExportXlsx = () => {
    if (!activeSheet) return;
    const aoa = [activeSheet.columns, ...activeSheet.rows];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, activeSheet.name.slice(0, 31) || "Sheet1");
    XLSX.writeFile(wb, `${activeSheet.name.replace(/[^a-z0-9-_]/gi, "_")}.xlsx`);
  };

  const handleExportCsv = () => {
    if (!activeSheet) return;
    const csv = toCsv(activeSheet.columns, activeSheet.rows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${activeSheet.name.replace(/[^a-z0-9-_]/gi, "_")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCellChange = (r: number, c: number, value: string) => {
    if (!activeSheet) return;
    const nextRows = activeSheet.rows.map((row, rIdx) => {
      if (rIdx !== r) return row;
      const copy = [...row];
      while (copy.length < activeSheet.columns.length) copy.push("");
      copy[c] = value;
      return copy;
    });
    updateActiveSheetLocal(activeSheet.columns, nextRows);
  };

  const handleHeaderChange = (c: number, value: string) => {
    if (!activeSheet) return;
    const nextCols = activeSheet.columns.map((col, idx) => (idx === c ? value : col));
    updateActiveSheetLocal(nextCols, activeSheet.rows);
  };

  const addRow = () => {
    if (!activeSheet) return;
    const nextRows = [...activeSheet.rows, activeSheet.columns.map(() => "")];
    updateActiveSheetLocal(activeSheet.columns, nextRows);
  };

  const duplicateRow = (r: number) => {
    if (!activeSheet) return;
    const copy = [...activeSheet.rows[r]];
    const nextRows = [
      ...activeSheet.rows.slice(0, r + 1),
      copy,
      ...activeSheet.rows.slice(r + 1),
    ];
    updateActiveSheetLocal(activeSheet.columns, nextRows);
  };

  const deleteRow = (r: number) => {
    if (!activeSheet || activeSheet.rows.length <= 1) return;
    const nextRows = activeSheet.rows.filter((_, idx) => idx !== r);
    updateActiveSheetLocal(activeSheet.columns, nextRows);
  };

  const addColumn = () => {
    if (!activeSheet) return;
    const nextCols = [
      ...activeSheet.columns,
      `Column ${colIndexToLetter(activeSheet.columns.length)}`,
    ];
    const nextRows = activeSheet.rows.map((row) => [...row, ""]);
    updateActiveSheetLocal(nextCols, nextRows);
  };

  const deleteColumn = (c: number) => {
    if (!activeSheet || activeSheet.columns.length <= 1) return;
    const nextCols = activeSheet.columns.filter((_, idx) => idx !== c);
    const nextRows = activeSheet.rows.map((row) => row.filter((_, idx) => idx !== c));
    updateActiveSheetLocal(nextCols, nextRows);
  };

  if (loading) {
    return <div className="py-10 text-center text-xs text-[var(--text-subtle)]">Loading spreadsheets...</div>;
  }

  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {sheets.map((s) => (
            <button
              key={s.id}
              onClick={() => setActiveSheetId(s.id)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors",
                s.id === activeSheetId
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:bg-[var(--surface-hover)]"
              )}
            >
              <Table2 className="h-3.5 w-3.5" />
              {s.name}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <form onSubmit={handleCreateSheet} className="flex items-center gap-1.5">
            <Input
              value={newSheetName}
              onChange={(e) => setNewSheetName(e.target.value)}
              placeholder="New sheet name..."
              className="h-8 w-36 text-xs"
            />
            <Button type="submit" size="sm" disabled={creating}>
              <Plus className="h-3.5 w-3.5" />
              Sheet
            </Button>
          </form>
          <label className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer">
            <Upload className="h-3.5 w-3.5" />
            Import CSV / XLSX
            <input
              type="file"
              multiple
              accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
              className="sr-only"
              onChange={handleImportSpreadsheet}
            />
          </label>
        </div>
      </div>

      {!activeSheet ? (
        <Card className="py-12 px-4 text-center space-y-2.5 border-dashed">
          <Table2 className="mx-auto h-8 w-8 text-[var(--text-subtle)]" />
          <p className="text-sm font-medium text-[var(--text)]">No spreadsheets in this project yet</p>
          <p className="text-xs text-[var(--text-subtle)]">
            Create a live collaborative sheet or import any CSV / Excel (.xlsx) file. Supports formulas like{" "}
            <code className="font-mono">=SUM(E1:E10)</code> and <code className="font-mono">=AVG(E1:E10)</code>.
          </p>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          {/* Sheet Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface-muted)]/45 px-3 py-2">
            <div className="flex items-center gap-2 min-w-0">
              <Input
                value={activeSheet.name}
                onChange={(e) =>
                  updateActiveSheetLocal(activeSheet.columns, activeSheet.rows, e.target.value)
                }
                className="h-7 w-44 text-xs font-semibold"
                aria-label="Spreadsheet name"
              />
              <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-subtle)] shrink-0">
                {savingState === "saving" ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Saving...
                  </>
                ) : savingState === "saved" ? (
                  <>
                    <Check className="h-3 w-3 text-[#3E5C45] dark:text-[#A3C2A8]" />
                    Saved
                  </>
                ) : null}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button size="sm" variant="outline" onClick={addRow}>
                <Plus className="h-3 w-3" /> Row
              </Button>
              <Button size="sm" variant="outline" onClick={addColumn}>
                <Plus className="h-3 w-3" /> Col
              </Button>
              <Button size="sm" variant="outline" onClick={handleExportCsv}>
                <Download className="h-3 w-3" /> CSV
              </Button>
              <Button size="sm" variant="outline" onClick={handleExportXlsx}>
                <Download className="h-3 w-3" /> XLSX
              </Button>
              <Button
                size="icon"
                variant="ghost"
                title="Delete sheet"
                onClick={handleDeleteSheet}
                className="hover:text-[var(--danger)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          {/* Formula bar hint */}
          <div className="border-b border-[var(--border)] bg-[var(--bg)]/60 px-3 py-1.5 text-[11px] text-[var(--text-subtle)] flex items-center justify-between gap-2 overflow-x-auto">
            <span>
              Tip: Start a cell with <code className="font-mono font-semibold text-[var(--text)]">=SUM(E1:E4)</code>,{" "}
              <code className="font-mono font-semibold text-[var(--text)]">=AVG(E1:E4)</code>,{" "}
              <code className="font-mono font-semibold text-[var(--text)]">=COUNT(E1:E4)</code>, or{" "}
              <code className="font-mono font-semibold text-[var(--text)]">=E1+E2</code>.
            </span>
          </div>

          {/* Spreadsheet Grid */}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs min-w-[600px]">
              <thead>
                <tr className="bg-[var(--surface-muted)]/70">
                  <th className="w-10 border-b border-r border-[var(--border)] px-2 py-1.5 text-center text-[10px] font-semibold text-[var(--text-subtle)]">
                    #
                  </th>
                  {activeSheet.columns.map((col, cIdx) => (
                    <th
                      key={cIdx}
                      className="min-w-[140px] border-b border-r border-[var(--border)] px-2 py-1 text-left font-medium"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] font-semibold text-[var(--text-subtle)]">
                          {colIndexToLetter(cIdx)}
                        </span>
                        {activeSheet.columns.length > 1 ? (
                          <button
                            onClick={() => deleteColumn(cIdx)}
                            className="text-[var(--text-subtle)] hover:text-[var(--danger)] cursor-pointer text-[10px]"
                            title={`Delete column ${colIndexToLetter(cIdx)}`}
                          >
                            ×
                          </button>
                        ) : null}
                      </div>
                      <input
                        value={col}
                        onChange={(e) => handleHeaderChange(cIdx, e.target.value)}
                        aria-label={`Header ${colIndexToLetter(cIdx)}`}
                        className="w-full bg-transparent text-xs font-semibold text-[var(--text)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]/40 rounded px-0.5"
                      />
                    </th>
                  ))}
                  <th className="w-14 border-b border-[var(--border)] px-1" />
                </tr>
              </thead>
              <tbody>
                {activeSheet.rows.map((row, rIdx) => (
                  <tr key={rIdx} className="group hover:bg-[var(--surface-hover)]/40">
                    <td className="border-b border-r border-[var(--border)] bg-[var(--surface-muted)]/35 px-2 py-1.5 text-center text-[10px] font-medium text-[var(--text-subtle)] tabular-nums">
                      {rIdx + 1}
                    </td>
                    {activeSheet.columns.map((_, cIdx) => {
                      const raw = row[cIdx] ?? "";
                      const isEditing =
                        editingCell?.r === rIdx && editingCell?.c === cIdx;
                      const display = isEditing ? raw : evaluateCell(raw, activeSheet.rows);
                      const isFormula = raw.trim().startsWith("=");
                      return (
                        <td
                          key={cIdx}
                          onClick={() => setEditingCell({ r: rIdx, c: cIdx })}
                          className="border-b border-r border-[var(--border)] p-0 cursor-text"
                        >
                          {isEditing ? (
                            <input
                              autoFocus
                              value={raw}
                              onChange={(e) => handleCellChange(rIdx, cIdx, e.target.value)}
                              onBlur={() => setEditingCell(null)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  if (rIdx + 1 < activeSheet.rows.length) {
                                    setEditingCell({ r: rIdx + 1, c: cIdx });
                                  } else {
                                    setEditingCell(null);
                                  }
                                } else if (e.key === "Tab") {
                                  e.preventDefault();
                                  const nextC = e.shiftKey ? cIdx - 1 : cIdx + 1;
                                  if (nextC >= 0 && nextC < activeSheet.columns.length) {
                                    setEditingCell({ r: rIdx, c: nextC });
                                  } else {
                                    setEditingCell(null);
                                  }
                                } else if (e.key === "Escape") {
                                  setEditingCell(null);
                                }
                              }}
                              className="h-8 w-full bg-[var(--surface)] px-2.5 text-xs text-[var(--text)] outline-none ring-2 ring-inset ring-[var(--accent)]"
                            />
                          ) : (
                            <div
                              className={cn(
                                "h-8 px-2.5 flex items-center text-xs truncate",
                                isNumericDisplay(display) ? "justify-end tabular-nums" : "justify-start",
                                isFormula
                                  ? "font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)]/40 tabular-nums"
                                  : "text-[var(--text)]"
                              )}
                              title={isFormula ? `Formula: ${raw}` : display}
                            >
                              {display}
                            </div>
                          )}
                        </td>
                      );
                    })}
                    <td className="border-b border-[var(--border)] px-1 text-center">
                      <div className="inline-flex items-center gap-0.5 opacity-60 group-hover:opacity-100">
                        <button
                          onClick={() => duplicateRow(rIdx)}
                          className="p-1 text-[var(--text-subtle)] hover:text-[var(--text)] cursor-pointer"
                          title="Duplicate row"
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                        {activeSheet.rows.length > 1 ? (
                          <button
                            onClick={() => deleteRow(rIdx)}
                            className="p-1 text-[var(--text-subtle)] hover:text-[var(--danger)] cursor-pointer"
                            title="Delete row"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
