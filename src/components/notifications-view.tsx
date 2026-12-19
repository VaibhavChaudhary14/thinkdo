"use client";

import * as React from "react";
import { Bell, CheckCheck, RefreshCw, Send } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/workspace-provider";
import { Badge, Button, Card } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import type { NotificationItem, TelegramMessageLog } from "@/types/database";

const TG_STATUS_STYLE: Record<string, string> = {
  sent: "bg-[#9A704F]/16 text-[#6E492D] border-[#9A704F]/40 dark:bg-[#9A704F]/28 dark:text-[#EED3B2]",
  delivered: "bg-[#3E5C45]/14 text-[#304A36] border-[#3E5C45]/35 dark:bg-[#3E5C45]/32 dark:text-[#BFD7C4]",
  read: "bg-[#3E5C45]/14 text-[#304A36] border-[#3E5C45]/35 dark:bg-[#3E5C45]/32 dark:text-[#BFD7C4]",
  failed: "bg-[#67343A]/16 text-[#5B2329] border-[#67343A]/45 dark:bg-[#8F4750]/35 dark:text-[#F4D0D4]",
  not_configured: "bg-[#D4BE9D]/45 text-[#5A4330] border-[#BEA077] dark:bg-[#5B493C]/65 dark:text-[#E5D2B5]",
  skipped: "bg-[#302622]/8 text-[#524036] border-[#C9B394] dark:bg-[#3D302A] dark:text-[#C8B297]",
  pending: "bg-[#D4BE9D]/35 text-[#4F3D34] border-[#C4A882]",
  queued: "bg-[#9A704F]/14 text-[#6F4C31] border-[#9A704F]/35",
};

export function NotificationsView() {
  const supabase = React.useMemo(() => createClient(), []);
  const { profile, members, notifications: cachedItems, dataVersion, setUnreadCount, openTask, triggerRefresh } = useWorkspace();
  const isAdmin = profile.role === "admin";

  const [tab, setTab] = React.useState<"inbox" | "telegram">("inbox");
  const [items, setItems] = React.useState<NotificationItem[]>(cachedItems);
  const [tgLogs, setTgLogs] = React.useState<TelegramMessageLog[]>([]);
  const [retryingId, setRetryingId] = React.useState<string | null>(null);

  const memberMap = React.useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);

  React.useEffect(() => {
    setItems(cachedItems);
  }, [cachedItems]);

  const load = React.useCallback(async () => {
    if (isAdmin) {
      const { data: logs } = await supabase
        .from("telegram_message_logs")
        .select("*")
        .eq("team_id", profile.team_id)
        .order("created_at", { ascending: false })
        .limit(50);
      setTgLogs((logs ?? []) as TelegramMessageLog[]);
    }
    triggerRefresh();
  }, [supabase, profile.team_id, isAdmin, triggerRefresh]);

  React.useEffect(() => {
    if (isAdmin) {
      supabase
        .from("telegram_message_logs")
        .select("*")
        .eq("team_id", profile.team_id)
        .order("created_at", { ascending: false })
        .limit(50)
        .then(({ data }) => setTgLogs((data ?? []) as TelegramMessageLog[]));
    }
  }, [supabase, profile.team_id, isAdmin, dataVersion]);

  const markRead = async (item: NotificationItem) => {
    if (!item.is_read) {
      await supabase
        .from("notifications")
        .update({ is_read: true, read_at: new Date().toISOString() })
        .eq("id", item.id);
      setItems((prev) => prev.map((n) => (n.id === item.id ? { ...n, is_read: true } : n)));
      setUnreadCount((c) => Math.max(0, c - 1));
    }
    if (item.task_id) openTask(item.task_id);
  };

  const markAllRead = async () => {
    await supabase
      .from("notifications")
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq("user_id", profile.id)
      .eq("is_read", false);
    setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
    setUnreadCount(0);
    toast.success("All notifications marked as read.");
  };

  const retryTelegram = async (logId: string) => {
    setRetryingId(logId);
    try {
      const res = await fetch("/api/telegram/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "retry", logId }),
      });
      const data = await res.json();
      if (data.ok) toast.success("Telegram alert resent.");
      else toast.error(data.error || `Status: ${data.status}`);
      await load();
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-[var(--text)]">
            Notifications
          </h1>
          <p className="text-sm text-[var(--text-subtle)]">
            Task assignments, comments, deadline alerts, and Telegram delivery history.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => void markAllRead()}>
          <CheckCheck className="h-4 w-4" />
          Mark all read
        </Button>
      </div>

      {isAdmin ? (
        <div className="flex items-center gap-1 border-b border-[var(--border)]">
          <button
            onClick={() => setTab("inbox")}
            className={cn(
              "inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium cursor-pointer",
              tab === "inbox"
                ? "border-[var(--accent)] text-[var(--accent-text)]"
                : "border-transparent text-[var(--text-muted)]"
            )}
          >
            <Bell className="h-3.5 w-3.5" />
            In-App Inbox ({items.length})
          </button>
          <button
            onClick={() => setTab("telegram")}
            className={cn(
              "inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium cursor-pointer",
              tab === "telegram"
                ? "border-[var(--accent)] text-[var(--accent-text)]"
                : "border-transparent text-[var(--text-muted)]"
            )}
          >
            <Send className="h-3.5 w-3.5 text-sky-500" />
            Telegram Delivery Logs ({tgLogs.length})
          </button>
        </div>
      ) : null}

      {tab === "inbox" ? (
        <Card className="overflow-hidden divide-y divide-[var(--border)]">
          {items.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--text-subtle)]">
              No notifications yet.
            </div>
          ) : (
            items.map((n) => (
              <button
                key={n.id}
                onClick={() => void markRead(n)}
                className={cn(
                  "flex w-full items-start gap-3 px-5 py-3.5 text-left hover:bg-[var(--surface-hover)] cursor-pointer transition-colors",
                  !n.is_read ? "bg-[var(--accent-soft)]/45" : ""
                )}
              >
                <span
                  className={cn(
                    "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                    !n.is_read ? "bg-[var(--accent)]" : "bg-transparent"
                  )}
                />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-[var(--text)]">{n.title}</div>
                  <div className="mt-0.5 text-xs text-[var(--text-subtle)]">{n.body}</div>
                </div>
                <span className="shrink-0 text-[11px] text-[var(--text-subtle)] tabular-nums">
                  {new Date(n.created_at).toLocaleString()}
                </span>
              </button>
            ))
          )}
        </Card>
      ) : (
        <Card className="overflow-hidden divide-y divide-[var(--border)]">
          {tgLogs.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--text-subtle)]">
              No Telegram alerts logged yet.
            </div>
          ) : (
            tgLogs.map((log) => {
              const recipient = log.recipient_user_id
                ? memberMap.get(log.recipient_user_id)
                : null;
              return (
                <div key={log.id} className="p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge className={TG_STATUS_STYLE[log.status] || TG_STATUS_STYLE.pending}>
                        {log.status.replace("_", " ")}
                      </Badge>
                      <span className="text-xs font-semibold text-[var(--text)]">
                        {recipient?.full_name || log.telegram_chat_id || "Recipient"}
                      </span>
                      <span className="text-[11px] text-[var(--text-subtle)]">
                        {log.event_type.replace(/_/g, " ")}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-[var(--text-subtle)] tabular-nums">
                        {new Date(log.created_at).toLocaleString()}
                      </span>
                      {log.status === "failed" || log.status === "not_configured" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={retryingId === log.id}
                          onClick={() => void retryTelegram(log.id)}
                        >
                          <RefreshCw className="h-3 w-3" />
                          Retry
                        </Button>
                      ) : null}
                    </div>
                  </div>
                  <p className="whitespace-pre-wrap rounded-lg bg-[var(--bg)] border border-[var(--border)] p-2.5 text-xs text-[var(--text-muted)]">
                    {log.payload_preview}
                  </p>
                  {log.last_error ? (
                    <p className="text-[11px] text-amber-700 dark:text-amber-300">
                      {log.last_error}
                    </p>
                  ) : null}
                </div>
              );
            })
          )}
        </Card>
      )}
    </div>
  );
}
