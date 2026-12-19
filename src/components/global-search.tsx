"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { FolderKanban, MessageSquare, Search, CheckSquare, Users } from "lucide-react";
import { useWorkspace } from "@/components/workspace-provider";
import { Badge } from "@/components/ui/primitives";
import { formatShortDate, TASK_PRIORITY_META, TASK_STATUS_META } from "@/lib/utils";
import type { TaskPriority, TaskStatus } from "@/types/database";

interface SearchResult {
  projects: Array<{ id: string; name: string; color: string; status: string }>;
  tasks: Array<{
    id: string;
    title: string;
    project_id: string;
    parent_task_id: string | null;
    status: TaskStatus;
    priority: TaskPriority;
    due_date: string | null;
    projects?: { name?: string; color?: string } | Array<{ name?: string; color?: string }>;
  }>;
  members: Array<{
    id: string;
    full_name: string;
    username: string;
    designation: string;
  }>;
  comments: Array<{
    id: string;
    body: string;
    task_id: string;
    tasks?: { title?: string; project_id?: string } | Array<{ title?: string; project_id?: string }>;
  }>;
}

export function GlobalSearchModal() {
  const router = useRouter();
  const { searchOpen, setSearchOpen, openTask } = useWorkspace();
  const [query, setQuery] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [results, setResults] = React.useState<SearchResult>({
    projects: [],
    tasks: [],
    members: [],
    comments: [],
  });
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!searchOpen) {
      setQuery("");
      setResults({ projects: [], tasks: [], members: [], comments: [] });
      return;
    }
    const timer = setTimeout(() => inputRef.current?.focus(), 40);
    return () => clearTimeout(timer);
  }, [searchOpen]);

  React.useEffect(() => {
    if (!searchOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSearchOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [searchOpen, setSearchOpen]);

  React.useEffect(() => {
    if (!searchOpen) return;
    const q = query.trim();
    if (!q) {
      setResults({ projects: [], tasks: [], members: [], comments: [] });
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, {
          signal: controller.signal,
        });
        if (res.ok) {
          const data = (await res.json()) as SearchResult;
          setResults(data);
        }
      } catch {
        // aborted
      } finally {
        setLoading(false);
      }
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, searchOpen]);

  if (!searchOpen) return null;

  const total =
    results.projects.length +
    results.tasks.length +
    results.members.length +
    results.comments.length;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4">
      <div
        className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px]"
        onClick={() => setSearchOpen(false)}
      />
      <div
        role="dialog"
        aria-modal="true"
        className="relative z-10 w-full max-w-xl overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl"
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--border)] px-4 py-3">
          <Search className="h-4 w-4 text-[var(--text-subtle)] shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search projects, tasks, subtasks, people, comments..."
            className="flex-1 bg-transparent text-sm text-[var(--text)] placeholder:text-[var(--text-subtle)] focus:outline-none"
          />
          {loading ? (
            <span className="text-[11px] text-[var(--text-subtle)]">Searching...</span>
          ) : (
            <kbd className="rounded border border-[var(--border)] px-1.5 py-0.5 text-[10px] text-[var(--text-subtle)]">
              ESC
            </kbd>
          )}
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2 space-y-3">
          {!query.trim() ? (
            <div className="py-10 text-center text-xs text-[var(--text-subtle)]">
              Type a keyword to jump to any project, task, teammate, or comment.
            </div>
          ) : total === 0 && !loading ? (
            <div className="py-10 text-center text-xs text-[var(--text-subtle)]">
              No matches found for &ldquo;{query}&rdquo;.
            </div>
          ) : null}

          {results.projects.length > 0 ? (
            <div>
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
                Projects
              </div>
              {results.projects.map((p) => (
                <button
                  key={p.id}
                  onClick={() => {
                    setSearchOpen(false);
                    router.push(`/projects/${p.id}`);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  <FolderKanban className="h-4 w-4 shrink-0" style={{ color: p.color }} />
                  <span className="flex-1 truncate font-medium text-[var(--text)]">
                    {p.name}
                  </span>
                </button>
              ))}
            </div>
          ) : null}

          {results.tasks.length > 0 ? (
            <div>
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
                Tasks & Subtasks
              </div>
              {results.tasks.map((t) => {
                const pRel = Array.isArray(t.projects) ? t.projects[0] : t.projects;
                return (
                  <button
                    key={t.id}
                    onClick={() => {
                      setSearchOpen(false);
                      openTask(t.id);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-[var(--surface-hover)] cursor-pointer"
                  >
                    <CheckSquare className="h-4 w-4 shrink-0 text-[var(--text-subtle)]" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-[var(--text)]">
                        {t.title}
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-[var(--text-subtle)]">
                        <span>{pRel?.name || "Project"}</span>
                        {t.parent_task_id ? <span>Subtask</span> : null}
                        {t.due_date ? <span>Due {formatShortDate(t.due_date)}</span> : null}
                      </div>
                    </div>
                    <Badge className={TASK_PRIORITY_META[t.priority].badgeClass}>
                      {TASK_PRIORITY_META[t.priority].label}
                    </Badge>
                    <Badge className={TASK_STATUS_META[t.status].badgeClass}>
                      {TASK_STATUS_META[t.status].label}
                    </Badge>
                  </button>
                );
              })}
            </div>
          ) : null}

          {results.members.length > 0 ? (
            <div>
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
                Team Members
              </div>
              {results.members.map((m) => (
                <button
                  key={m.id}
                  onClick={() => {
                    setSearchOpen(false);
                    router.push(`/team`);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  <Users className="h-4 w-4 shrink-0 text-[var(--text-subtle)]" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-[var(--text)]">
                      {m.full_name}
                    </div>
                    <div className="truncate text-[11px] text-[var(--text-subtle)]">
                      @{m.username} · {m.designation}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          ) : null}

          {results.comments.length > 0 ? (
            <div>
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
                Comments
              </div>
              {results.comments.map((c) => {
                const tRel = Array.isArray(c.tasks) ? c.tasks[0] : c.tasks;
                return (
                  <button
                    key={c.id}
                    onClick={() => {
                      setSearchOpen(false);
                      openTask(c.task_id);
                    }}
                    className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-[var(--surface-hover)] cursor-pointer"
                  >
                    <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-subtle)]" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium text-[var(--text)]">
                        {tRel?.title || "Task comment"}
                      </div>
                      <div className="line-clamp-1 text-xs text-[var(--text-subtle)]">
                        {c.body}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
