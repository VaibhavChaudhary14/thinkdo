"use client";

import * as React from "react";
import { Download, ExternalLink, FileText, X, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import { formatFileSize } from "@/lib/utils";
import type { TaskAttachment } from "@/types/database";

function parseCsvRows(raw: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    const next = raw[i + 1];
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
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

export function FilePreviewModal({
  attachment,
  onClose,
}: {
  attachment: TaskAttachment | null;
  onClose: () => void;
}) {
  const [signedUrl, setSignedUrl] = React.useState<string | null>(null);
  const [textContent, setTextContent] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [zoomed, setZoomed] = React.useState(false);

  React.useEffect(() => {
    if (!attachment) {
      setSignedUrl(null);
      setTextContent(null);
      setError(null);
      setZoomed(false);
      return;
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);

    let cancelled = false;
    setLoading(true);
    setError(null);
    setTextContent(null);

    const lower = attachment.file_name.toLowerCase();
    const isTextLike =
      attachment.mime_type.startsWith("text/") ||
      attachment.mime_type === "application/json" ||
      lower.endsWith(".csv") ||
      lower.endsWith(".md") ||
      lower.endsWith(".txt") ||
      lower.endsWith(".json");

    fetch(`/api/attachments/${attachment.id}?format=json`)
      .then(async (res) => {
        const data = (await res.json()) as { url?: string; error?: string };
        if (!res.ok || !data.url) {
          throw new Error(data.error || "Could not load file preview.");
        }
        if (cancelled) return;
        setSignedUrl(data.url);

        if (isTextLike) {
          const textRes = await fetch(data.url);
          if (textRes.ok && !cancelled) {
            const txt = await textRes.text();
            setTextContent(txt.slice(0, 200000));
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load preview.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      window.removeEventListener("keydown", onKey);
    };
  }, [attachment, onClose]);

  if (!attachment) return null;

  const lower = attachment.file_name.toLowerCase();
  const isImage =
    attachment.mime_type.startsWith("image/") ||
    /\.(png|jpe?g|webp|gif|svg)$/i.test(lower);
  const isPdf =
    attachment.mime_type === "application/pdf" || lower.endsWith(".pdf");
  const isCsv = attachment.mime_type === "text/csv" || lower.endsWith(".csv");
  const csvRows = isCsv && textContent ? parseCsvRows(textContent).slice(0, 200) : [];

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-2 sm:p-6">
      <div
        className="fixed inset-0 bg-[#302622]/70 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        className="relative z-10 flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] shadow-2xl"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3 shrink-0">
          <div className="min-w-0 flex items-center gap-2.5">
            <FileText className="h-4 w-4 shrink-0 text-[var(--accent)]" />
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-[var(--text)]">
                {attachment.file_name}
              </div>
              <div className="text-[11px] text-[var(--text-subtle)] tabular-nums">
                {formatFileSize(attachment.file_size)} · {attachment.mime_type || "file"}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isImage ? (
              <Button
                size="icon"
                variant="outline"
                onClick={() => setZoomed((z) => !z)}
                title={zoomed ? "Fit to window" : "Zoom in"}
              >
                {zoomed ? <ZoomOut className="h-4 w-4" /> : <ZoomIn className="h-4 w-4" />}
              </Button>
            ) : null}
            <a href={`/api/attachments/${attachment.id}?inline=1`} target="_blank" rel="noreferrer">
              <Button size="sm" variant="outline">
                <ExternalLink className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Open Tab</span>
              </Button>
            </a>
            <a href={`/api/attachments/${attachment.id}`} download={attachment.file_name}>
              <Button size="sm">
                <Download className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Download</span>
              </Button>
            </a>
            <Button size="icon" variant="ghost" onClick={onClose} aria-label="Close preview">
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Viewer Area */}
        <div className="flex-1 overflow-auto bg-[var(--bg)] p-3 sm:p-5 flex items-center justify-center">
          {loading ? (
            <div className="text-sm text-[var(--text-subtle)]">Loading preview...</div>
          ) : error ? (
            <div className="text-center space-y-2">
              <p className="text-sm text-[var(--danger)]">{error}</p>
              <a href={`/api/attachments/${attachment.id}`} download={attachment.file_name}>
                <Button size="sm">Download Instead</Button>
              </a>
            </div>
          ) : isImage && signedUrl ? (
            <div className="w-full h-full overflow-auto flex items-center justify-center">
              <img
                src={signedUrl}
                alt={attachment.file_name}
                className={
                  zoomed
                    ? "max-w-none rounded-lg shadow-md"
                    : "max-h-full max-w-full rounded-lg object-contain shadow-md"
                }
              />
            </div>
          ) : isPdf && signedUrl ? (
            <iframe
              src={signedUrl}
              title={attachment.file_name}
              className="h-full w-full rounded-lg border border-[var(--border)] bg-white"
            />
          ) : isCsv && csvRows.length > 0 ? (
            <div className="h-full w-full overflow-auto rounded-lg border border-[var(--border)] bg-[var(--surface)]">
              <table className="w-full border-collapse text-xs">
                <thead className="sticky top-0 bg-[var(--surface-muted)]">
                  <tr>
                    <th className="border-b border-r border-[var(--border)] px-2 py-2 text-left text-[10px] font-semibold text-[var(--text-subtle)]">
                      #
                    </th>
                    {csvRows[0].map((col, idx) => (
                      <th
                        key={idx}
                        className="border-b border-r border-[var(--border)] px-3 py-2 text-left font-semibold text-[var(--text)] whitespace-nowrap"
                      >
                        {col || `Column ${idx + 1}`}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {csvRows.slice(1).map((r, rIdx) => (
                    <tr key={rIdx} className="hover:bg-[var(--surface-hover)]/60">
                      <td className="border-b border-r border-[var(--border)] px-2 py-1.5 text-[10px] text-[var(--text-subtle)] tabular-nums">
                        {rIdx + 1}
                      </td>
                      {csvRows[0].map((_, cIdx) => (
                        <td
                          key={cIdx}
                          className="border-b border-r border-[var(--border)] px-3 py-1.5 text-[var(--text-muted)] whitespace-nowrap"
                        >
                          {r[cIdx] ?? ""}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : textContent !== null ? (
            <pre className="h-full w-full overflow-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 font-mono text-xs leading-relaxed text-[var(--text)] whitespace-pre-wrap">
              {textContent}
            </pre>
          ) : (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center space-y-3 max-w-md">
              <FileText className="mx-auto h-10 w-10 text-[var(--text-subtle)]" />
              <div>
                <p className="text-sm font-semibold text-[var(--text)]">{attachment.file_name}</p>
                <p className="mt-1 text-xs text-[var(--text-subtle)]">
                  Inline preview is not available for this file type. Download it to open on your device.
                </p>
              </div>
              <a href={`/api/attachments/${attachment.id}`} download={attachment.file_name}>
                <Button size="sm">
                  <Download className="h-3.5 w-3.5" />
                  Download File
                </Button>
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
