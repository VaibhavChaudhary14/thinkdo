import * as XLSX from "xlsx";
import type { TaskPriority, TaskStatus, UserProfile } from "@/types/database";

export interface ParsedImportTask {
  rowNumber: number;
  title: string;
  description: string;
  priority: TaskPriority;
  status: TaskStatus;
  start_date: string | null;
  due_date: string | null;
  assigneeIds: string[];
  rawAssigneeText: string;
  unmatchedNames: string[];
}

function parseCsvMatrix(text: string): string[][] {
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
    if (row.some((c) => c.trim().length > 0)) parsed.push(row);
  }
  return parsed;
}

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function findColIndex(headers: string[], aliases: string[]): number {
  const norm = headers.map(normalizeHeader);
  for (const alias of aliases) {
    const idx = norm.indexOf(alias);
    if (idx !== -1) return idx;
  }
  for (const alias of aliases) {
    const idx = norm.findIndex((h) => h.includes(alias));
    if (idx !== -1) return idx;
  }
  return -1;
}

function normalizePriority(raw: string): TaskPriority {
  const v = raw.trim().toLowerCase();
  if (!v) return "medium";
  if (v.includes("urg") || v.includes("crit") || v === "p0") return "urgent";
  if (v.includes("high") || v === "p1") return "high";
  if (v.includes("low") || v === "p3") return "low";
  return "medium";
}

function normalizeStatus(raw: string): TaskStatus {
  const v = raw.trim().toLowerCase();
  if (!v) return "to_do";
  if (v.includes("comp") || v.includes("done") || v.includes("finish") || v.includes("closed")) {
    return "completed";
  }
  if (v.includes("prog") || v.includes("doing") || v === "wip" || v.includes("active")) {
    return "in_progress";
  }
  if (v.includes("rev")) return "under_review";
  if (v.includes("block") || v.includes("hold")) return "blocked";
  if (v.includes("back")) return "backlog";
  return "to_do";
}

function parseDateValue(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;

  // Handle DD/MM/YYYY or DD-MM-YYYY
  const dmy = v.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (dmy) {
    const first = Number(dmy[1]);
    const second = Number(dmy[2]);
    let year = Number(dmy[3]);
    if (year < 100) year += 2000;
    // If first > 12 it must be DD/MM, otherwise treat as DD/MM by default (or MM/DD if second > 12)
    const month = second > 12 ? first : second;
    const day = second > 12 ? second : first;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }

  const parsed = new Date(v);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return null;
}

function matchSingleToken(token: string, members: UserProfile[]): UserProfile | null {
  const clean = token.trim().replace(/^@/, "").toLowerCase().replace(/\s+/g, " ");
  if (!clean || clean.length < 2) return null;

  // 1. Exact username or full_name match
  const exact = members.find(
    (m) =>
      m.username.toLowerCase() === clean ||
      m.full_name.trim().toLowerCase() === clean
  );
  if (exact) return exact;

  // 2. First name exact match (if unique or first match)
  const firstMatches = members.filter((m) => {
    const first = m.full_name.trim().toLowerCase().split(/\s+/)[0];
    return first === clean;
  });
  if (firstMatches.length === 1) return firstMatches[0];

  // 3. Substring / prefix match for tokens >= 3 chars
  if (clean.length >= 3) {
    const partial = members.filter(
      (m) =>
        m.full_name.toLowerCase().includes(clean) ||
        m.username.toLowerCase().includes(clean)
    );
    if (partial.length >= 1) return partial[0];
  }

  return firstMatches[0] ?? null;
}

export function matchMembersFromText(
  explicitAssigneeText: string,
  fallbackText: string,
  members: UserProfile[]
): { assigneeIds: string[]; unmatchedNames: string[] } {
  const matchedIds = new Set<string>();
  const unmatchedNames: string[] = [];

  if (explicitAssigneeText.trim()) {
    const tokens = explicitAssigneeText
      .split(/[,;&\/|\n]+|\band\b/i)
      .map((t) => t.trim())
      .filter(Boolean);

    for (const tok of tokens) {
      if (/^(unassigned|none|tbd|na|n\/a|-)$/i.test(tok)) continue;
      const found = matchSingleToken(tok, members);
      if (found) {
        matchedIds.add(found.id);
      } else {
        unmatchedNames.push(tok);
      }
    }
  }

  // Also scan title/description for @username or mentioned member names if no explicit assignees matched
  if (matchedIds.size === 0 && fallbackText.trim()) {
    const lowerText = fallbackText.toLowerCase();

    // Check @username mentions
    const atMentions = lowerText.match(/@([a-z0-9._-]{3,32})/g) ?? [];
    for (const mention of atMentions) {
      const uname = mention.slice(1);
      const found = members.find((m) => m.username.toLowerCase() === uname);
      if (found) matchedIds.add(found.id);
    }

    // Check full_name word-boundary mentions
    for (const m of members) {
      const full = m.full_name.trim().toLowerCase();
      if (full.length >= 3 && new RegExp(`\\b${full.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(lowerText)) {
        matchedIds.add(m.id);
      }
    }

    // If still none, check unique first names (>= 3 chars)
    if (matchedIds.size === 0) {
      const firstNameCounts = new Map<string, number>();
      for (const m of members) {
        const first = m.full_name.trim().toLowerCase().split(/\s+/)[0] || "";
        if (first.length >= 3) {
          firstNameCounts.set(first, (firstNameCounts.get(first) ?? 0) + 1);
        }
      }
      for (const m of members) {
        const first = m.full_name.trim().toLowerCase().split(/\s+/)[0] || "";
        if (
          first.length >= 3 &&
          firstNameCounts.get(first) === 1 &&
          new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(lowerText)
        ) {
          matchedIds.add(m.id);
        }
      }
    }
  }

  return { assigneeIds: Array.from(matchedIds), unmatchedNames };
}

export async function parseTasksFromFile(
  file: File,
  members: UserProfile[]
): Promise<ParsedImportTask[]> {
  let matrix: string[][] = [];
  const isCsv = /\.csv$/i.test(file.name) || file.type === "text/csv";

  if (isCsv) {
    matrix = parseCsvMatrix(await file.text());
  } else {
    const buffer = await file.arrayBuffer();
    const wb = XLSX.read(buffer, { type: "array", cellDates: true, cellNF: true });
    const firstSheet = wb.SheetNames[0];
    if (!firstSheet || !wb.Sheets[firstSheet]) return [];
    const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[firstSheet], {
      header: 1,
      raw: false,
      defval: "",
    });
    matrix = rawMatrix
      .map((r) => r.map((c) => String(c ?? "")))
      .filter((r) => r.some((c) => c.trim().length > 0));
  }

  if (matrix.length < 2) return [];

  const headers = matrix[0];
  let titleIdx = findColIndex(headers, [
    "title",
    "task",
    "task name",
    "tasks",
    "name",
    "item",
    "subject",
    "summary",
    "todo",
    "to do",
  ]);
  if (titleIdx === -1) titleIdx = 0;

  const descIdx = findColIndex(headers, ["description", "desc", "details", "notes", "note"]);
  const assigneeIdx = findColIndex(headers, [
    "assignee",
    "assignees",
    "assigned to",
    "assigned",
    "owner",
    "member",
    "members",
    "responsible",
    "person",
    "who",
    "pic",
  ]);
  const priorityIdx = findColIndex(headers, ["priority", "urgency", "level"]);
  const statusIdx = findColIndex(headers, ["status", "state", "stage"]);
  const startIdx = findColIndex(headers, ["start date", "start", "begin"]);
  const dueIdx = findColIndex(headers, ["due date", "deadline", "due", "target date", "end date"]);

  const tasks: ParsedImportTask[] = [];
  for (let r = 1; r < matrix.length; r++) {
    const row = matrix[r];
    const title = (row[titleIdx] ?? "").trim();
    if (!title) continue;

    const description = descIdx !== -1 ? (row[descIdx] ?? "").trim() : "";
    const rawAssigneeText = assigneeIdx !== -1 ? (row[assigneeIdx] ?? "").trim() : "";
    const priority = priorityIdx !== -1 ? normalizePriority(row[priorityIdx] ?? "") : "medium";
    const status = statusIdx !== -1 ? normalizeStatus(row[statusIdx] ?? "") : "to_do";
    const start_date = startIdx !== -1 ? parseDateValue(row[startIdx] ?? "") : null;
    const due_date = dueIdx !== -1 ? parseDateValue(row[dueIdx] ?? "") : null;

    const { assigneeIds, unmatchedNames } = matchMembersFromText(
      rawAssigneeText,
      `${title} ${description}`,
      members
    );

    tasks.push({
      rowNumber: r + 1,
      title,
      description,
      priority,
      status,
      start_date,
      due_date,
      assigneeIds,
      rawAssigneeText,
      unmatchedNames,
    });
  }

  return tasks;
}
