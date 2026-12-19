"use client";

import * as React from "react";
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Lock,
  RefreshCw,
  Send,
  Shield,
  Upload,
  User,
} from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/workspace-provider";
import { Avatar } from "@/components/ui/avatar";
import { Badge, Button, Card, Input } from "@/components/ui/primitives";
import type { NotificationPreferences, WorkspaceSettings } from "@/types/database";

export function SettingsView() {
  const supabase = React.useMemo(() => createClient(), []);
  const { profile, team, settings, setSettings, triggerRefresh } = useWorkspace();
  const isAdmin = profile.role === "admin";

  // Profile
  const [fullName, setFullName] = React.useState(profile.full_name);
  const [designation, setDesignation] = React.useState(profile.designation);
  const [chatId, setChatId] = React.useState(profile.telegram_chat_id || "");
  const [optIn, setOptIn] = React.useState(profile.telegram_opt_in !== false);
  const [uploadingAvatar, setUploadingAvatar] = React.useState(false);

  // Telegram linking
  const [tgConfigured, setTgConfigured] = React.useState<boolean | null>(null);
  const [botUsername, setBotUsername] = React.useState<string | null>(null);
  const [linkData, setLinkData] = React.useState<{
    token: string;
    command: string;
    deepLink: string | null;
    botUsername?: string | null;
  } | null>(null);
  const [linkingBusy, setLinkingBusy] = React.useState(false);
  const [syncingBusy, setSyncingBusy] = React.useState(false);
  const [testingTg, setTestingTg] = React.useState(false);

  // Preferences
  const [prefs, setPrefs] = React.useState<NotificationPreferences | null>(null);

  // Password
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [pwBusy, setPwBusy] = React.useState(false);

  // Workspace Admin
  const [wsDraft, setWsDraft] = React.useState<WorkspaceSettings>(settings);

  React.useEffect(() => {
    supabase
      .from("notification_preferences")
      .select("*")
      .eq("user_id", profile.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data) setPrefs(data as NotificationPreferences);
      });

    fetch("/api/telegram/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "status" }),
    })
      .then((r) => r.json())
      .then((d: { configured?: boolean; botUsername?: string | null }) => {
        setTgConfigured(Boolean(d.configured));
        setBotUsername(d.botUsername || null);
      })
      .catch(() => setTgConfigured(false));
  }, [supabase, profile.id]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const { error } = await supabase
      .from("users")
      .update({
        full_name: fullName.trim(),
        designation: designation.trim(),
        telegram_chat_id: chatId.trim() || null,
        telegram_opt_in: optIn,
      })
      .eq("id", profile.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Profile saved.");
    triggerRefresh();
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const ext = file.name.split(".").pop() || "png";
      const path = `${profile.team_id}/${profile.id}/avatar.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("avatars")
        .upload(path, file, { upsert: true, contentType: file.type });
      if (upErr) {
        toast.error(upErr.message);
        return;
      }
      const { data: pub } = supabase.storage.from("avatars").getPublicUrl(path);
      const urlWithBust = `${pub.publicUrl}?t=${Date.now()}`;
      await supabase.from("users").update({ avatar_url: urlWithBust }).eq("id", profile.id);
      toast.success("Profile picture updated.");
      triggerRefresh();
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleGenerateTelegramLink = async () => {
    setLinkingBusy(true);
    try {
      const res = await fetch("/api/telegram/link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "generate" }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Could not create Telegram link.");
        return;
      }
      setLinkData(data);
    } finally {
      setLinkingBusy(false);
    }
  };

  const handleSyncTelegram = async () => {
    setSyncingBusy(true);
    try {
      const res = await fetch("/api/telegram/link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "sync" }),
      });
      const data = await res.json();
      if (!data.ok) {
        toast.error(data.error || "Connection not detected yet.");
        return;
      }
      setChatId(data.chatId);
      setLinkData(null);
      toast.success("Telegram connected! Confirmation message sent.");
      triggerRefresh();
    } finally {
      setSyncingBusy(false);
    }
  };

  const handleTestTelegram = async () => {
    setTestingTg(true);
    try {
      const res = await fetch("/api/telegram/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "test", chatId: chatId.trim() || undefined }),
      });
      const data = await res.json();
      if (data.ok) toast.success("Test Telegram alert sent! Check your phone.");
      else toast.error(data.error || `Status: ${data.status}`);
    } finally {
      setTestingTg(false);
    }
  };

  const togglePref = async (key: keyof NotificationPreferences) => {
    if (!prefs) return;
    const nextVal = !(prefs[key] !== false);
    setPrefs({ ...prefs, [key]: nextVal });
    const { error } = await supabase
      .from("notification_preferences")
      .upsert(
        { ...prefs, [key]: nextVal, user_id: profile.id, team_id: profile.team_id },
        { onConflict: "user_id" }
      );
    if (error) toast.error(error.message);
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast.error("Password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("Passwords do not match.");
      return;
    }
    setPwBusy(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/admin-users`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ action: "change_own_password", new_password: newPassword }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Could not update password.");
        return;
      }
      setNewPassword("");
      setConfirmPassword("");
      toast.success("Password updated.");
    } finally {
      setPwBusy(false);
    }
  };

  const handleSaveWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    const { data, error } = await supabase
      .from("workspace_settings")
      .update({
        workspace_name: wsDraft.workspace_name.trim() || "Thinkdo",
        allow_member_project_creation: wsDraft.allow_member_project_creation,
        allow_member_reassign: wsDraft.allow_member_reassign,
        telegram_enabled: wsDraft.telegram_enabled !== false,
        whatsapp_reminder_hours_before: wsDraft.whatsapp_reminder_hours_before,
      })
      .eq("team_id", profile.team_id)
      .select("*")
      .single();

    if (error || !data) {
      toast.error(error?.message || "Failed to save workspace settings.");
      return;
    }
    setSettings(data as WorkspaceSettings);
    toast.success("Workspace settings updated.");
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight text-[var(--text)]">
          Settings
        </h1>
        <p className="text-sm text-[var(--text-subtle)]">
          Manage your profile, Telegram instant alerts, password, and workspace settings.
        </p>
      </div>

      {/* Profile */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center gap-2">
          <User className="h-4 w-4 text-[var(--accent)]" />
          <h2 className="text-sm font-semibold text-[var(--text)]">My Profile</h2>
        </div>

        <div className="flex items-center gap-4">
          <Avatar user={profile} size="lg" />
          <div>
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--surface-hover)] cursor-pointer">
              <Upload className="h-3.5 w-3.5" />
              {uploadingAvatar ? "Uploading..." : "Change Photo"}
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={handleAvatarUpload}
              />
            </label>
            <p className="mt-1 text-[11px] text-[var(--text-subtle)]">
              Username: <code className="font-mono">@{profile.username}</code>
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveProfile} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
              Full Name
            </label>
            <Input value={fullName} onChange={(e) => setFullName(e.target.value)} required />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
              Designation
            </label>
            <Input value={designation} onChange={(e) => setDesignation(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
              Telegram Chat ID (auto-filled when linked)
            </label>
            <Input
              value={chatId}
              onChange={(e) => setChatId(e.target.value)}
              placeholder="e.g., 123456789"
            />
          </div>
          <label className="flex items-center gap-2.5 pt-5 text-xs text-[var(--text-muted)] cursor-pointer">
            <input
              type="checkbox"
              checked={optIn}
              onChange={(e) => setOptIn(e.target.checked)}
              className="h-4 w-4 rounded accent-[var(--accent)]"
            />
            <span>Receive instant Telegram task notifications</span>
          </label>
          <div className="sm:col-span-2 flex justify-end">
            <Button type="submit" size="sm">
              Save Profile
            </Button>
          </div>
        </form>
      </Card>

      {/* Connect Telegram Bot */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Send className="h-4 w-4 text-sky-500" />
            <h2 className="text-sm font-semibold text-[var(--text)]">
              Connect Telegram Instant Alerts
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {chatId ? (
              <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                Linked
              </Badge>
            ) : null}
            <Badge
              className={
                tgConfigured
                  ? "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300"
                  : "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300"
              }
            >
              {tgConfigured
                ? botUsername
                  ? `Bot: @${botUsername}`
                  : "Bot Configured"
                : "TELEGRAM_BOT_TOKEN needed"}
            </Badge>
          </div>
        </div>

        <p className="text-xs text-[var(--text-muted)]">
          Receive instant phone and desktop notifications for task assignments, reassignments, deadline changes, urgent tasks, and reminders right inside Telegram.
        </p>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            disabled={!tgConfigured || linkingBusy}
            onClick={() => void handleGenerateTelegramLink()}
          >
            <Send className="h-3.5 w-3.5" />
            {linkingBusy ? "Generating..." : chatId ? "Re-link Telegram" : "Connect Telegram"}
          </Button>
          {chatId ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!tgConfigured || testingTg}
              onClick={() => void handleTestTelegram()}
            >
              {testingTg ? "Sending..." : "Send Test Alert"}
            </Button>
          ) : null}
        </div>

        {linkData ? (
          <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 space-y-2.5 text-xs text-sky-950 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-100">
            <p className="font-semibold">Step 1: Open your Telegram bot and tap Start</p>
            <div className="flex flex-wrap items-center gap-2">
              {linkData.deepLink ? (
                <a
                  href={linkData.deepLink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 font-medium text-white hover:bg-sky-700"
                >
                  Open @{linkData.botUsername} in Telegram
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  void navigator.clipboard.writeText(linkData.command);
                  toast.success("Copied /start command.");
                }}
              >
                <Copy className="h-3.5 w-3.5" />
                Copy <code className="font-mono">{linkData.command}</code>
              </Button>
            </div>
            <p className="pt-1 font-semibold">
              Step 2: After tapping Start in Telegram, click Check Connection
            </p>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={syncingBusy}
              onClick={() => void handleSyncTelegram()}
            >
              <RefreshCw className={syncingBusy ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} />
              {syncingBusy ? "Checking..." : "Check Connection"}
            </Button>
          </div>
        ) : null}

        {prefs ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-[var(--border)]">
            {(
              [
                ["telegram_task_assigned", "New task assignment"],
                ["telegram_task_reassigned", "Task reassignment"],
                ["telegram_deadline_changed", "Deadline changes"],
                ["telegram_deadline_reminder", "Deadline reminders"],
                ["telegram_urgent_task", "Urgent task alerts"],
                ["telegram_project_announcements", "Project announcements"],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] px-3 py-2 text-xs cursor-pointer"
              >
                <span className="font-medium text-[var(--text)]">{label}</span>
                <input
                  type="checkbox"
                  checked={prefs[key] !== false}
                  onChange={() => void togglePref(key)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
              </label>
            ))}
          </div>
        ) : null}
      </Card>

      {/* Password Change */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4 text-[var(--accent)]" />
          <h2 className="text-sm font-semibold text-[var(--text)]">Change Password</h2>
        </div>
        <form onSubmit={handleChangePassword} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Input
            type="password"
            autoComplete="new-password"
            placeholder="New password (min 8 chars)"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            minLength={8}
            required
          />
          <Input
            type="password"
            autoComplete="new-password"
            placeholder="Confirm new password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            minLength={8}
            required
          />
          <Button type="submit" disabled={pwBusy}>
            {pwBusy ? "Updating..." : "Update Password"}
          </Button>
        </form>
      </Card>

      {/* Admin Workspace Settings */}
      {isAdmin ? (
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-indigo-600" />
              <h2 className="text-sm font-semibold text-[var(--text)]">
                Workspace Settings (Admin)
              </h2>
            </div>
            <div className="flex items-center gap-2 text-xs text-[var(--text-subtle)]">
              <span>Invite code:</span>
              <code className="rounded bg-[var(--bg)] border border-[var(--border)] px-1.5 py-0.5 font-mono font-semibold text-[var(--text)]">
                {team.slug}
              </code>
            </div>
          </div>

          <form onSubmit={handleSaveWorkspace} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
                  Workspace Name
                </label>
                <Input
                  value={wsDraft.workspace_name}
                  onChange={(e) =>
                    setWsDraft({ ...wsDraft, workspace_name: e.target.value })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
                  Reminder Window (Hours before deadline)
                </label>
                <Input
                  type="number"
                  min={1}
                  max={168}
                  value={wsDraft.whatsapp_reminder_hours_before}
                  onChange={(e) =>
                    setWsDraft({
                      ...wsDraft,
                      whatsapp_reminder_hours_before: Number(e.target.value) || 24,
                    })
                  }
                />
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={wsDraft.allow_member_project_creation}
                  onChange={(e) =>
                    setWsDraft({
                      ...wsDraft,
                      allow_member_project_creation: e.target.checked,
                    })
                  }
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                <span>Allow Team Members to create new projects</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={wsDraft.telegram_enabled !== false}
                  onChange={(e) =>
                    setWsDraft({ ...wsDraft, telegram_enabled: e.target.checked })
                  }
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                <span>Enable automatic Telegram notifications</span>
              </label>
            </div>

            <p className="text-[11px] text-[var(--text-subtle)]">
              Add <code className="font-mono">TELEGRAM_BOT_TOKEN</code> and{" "}
              <code className="font-mono">TELEGRAM_BOT_USERNAME</code> in{" "}
              <code className="font-mono">.env.local</code> (and Vercel). Production webhook URL:{" "}
              <code className="font-mono">/api/telegram/webhook</code>.
            </p>

            <div className="flex justify-end">
              <Button type="submit" size="sm">
                Save Workspace Settings
              </Button>
            </div>
          </form>
        </Card>
      ) : null}
    </div>
  );
}
