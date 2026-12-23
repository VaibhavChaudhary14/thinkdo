"use client";

import * as React from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  Ban,
  Copy,
  Download,
  Link2,
  Plus,
  QrCode,
  Share2,
} from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/workspace-provider";
import { Badge, Button, Card, Input, Select } from "@/components/ui/primitives";
import { cn, ROLE_META } from "@/lib/utils";
import type { WorkspaceInvite } from "@/types/database";

function generateInviteToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function WorkspaceInvitePanel() {
  const supabase = React.useMemo(() => createClient(), []);
  const { profile, team, settings } = useWorkspace();
  const canManage = profile.role === "admin" || profile.role === "project_manager";

  const [invites, setInvites] = React.useState<WorkspaceInvite[]>([]);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [label, setLabel] = React.useState("");
  const [role, setRole] = React.useState<"team_member" | "project_manager">("team_member");
  const [expiryDays, setExpiryDays] = React.useState("30");
  const [creating, setCreating] = React.useState(false);
  const [showQrModal, setShowQrModal] = React.useState(false);
  const qrRef = React.useRef<HTMLDivElement>(null);

  const origin = React.useMemo(() => {
    if (typeof window !== "undefined") return window.location.origin;
    return settings.app_url || "https://thinkdoo.vercel.app";
  }, [settings.app_url]);

  const loadInvites = React.useCallback(async () => {
    const { data } = await supabase
      .from("workspace_invites")
      .select("*")
      .eq("team_id", team.id)
      .order("created_at", { ascending: false });
    const list = (data ?? []) as WorkspaceInvite[];
    setInvites(list);
    setSelectedId((prev) => {
      if (prev && list.some((i) => i.id === prev && i.is_active)) return prev;
      return list.find((i) => i.is_active)?.id ?? null;
    });
  }, [supabase, team.id]);

  React.useEffect(() => {
    void loadInvites();
  }, [loadInvites]);

  const activeInvites = invites.filter((i) => {
    if (!i.is_active) return false;
    if (i.expires_at && new Date(i.expires_at) < new Date()) return false;
    return true;
  });
  const activeInvite = activeInvites.find((i) => i.id === selectedId) ?? activeInvites[0] ?? null;

  const inviteUrl = activeInvite
    ? `${origin}/login?mode=register&invite=${activeInvite.token}`
    : "";

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const expiresAt =
        expiryDays === "never"
          ? null
          : new Date(Date.now() + Number(expiryDays) * 86400000).toISOString();
      const { data, error } = await supabase
        .from("workspace_invites")
        .insert({
          team_id: team.id,
          token: generateInviteToken(),
          label: label.trim() || `${role === "project_manager" ? "PM" : "Team"} Invite`,
          role,
          expires_at: expiresAt,
          created_by: profile.id,
        })
        .select("*")
        .single();
      if (error || !data) {
        toast.error(error?.message || "Could not create invite link.");
        return;
      }
      setLabel("");
      setSelectedId(data.id);
      toast.success("Invite link and QR code created.");
      await loadInvites();
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (id: string) => {
    if (!window.confirm("Revoke this invite link? Anyone with it will no longer be able to join.")) return;
    const { error } = await supabase
      .from("workspace_invites")
      .update({ is_active: false })
      .eq("id", id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Invite link revoked.");
    await loadInvites();
  };

  const handleCopy = () => {
    if (!inviteUrl) return;
    void navigator.clipboard.writeText(inviteUrl);
    toast.success("Invite link copied.");
  };

  const handleShare = async () => {
    if (!inviteUrl) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Join ${team.name} on Thinkdo`,
          text: `Use this link to create your account and join ${team.name} on Thinkdo:`,
          url: inviteUrl,
        });
        return;
      } catch {
        // fallback to copy
      }
    }
    handleCopy();
  };

  const handleDownloadQr = () => {
    const svg = qrRef.current?.querySelector("svg");
    if (!svg) return;
    const serializer = new XMLSerializer();
    const source = serializer.serializeToString(svg);
    const canvas = document.createElement("canvas");
    canvas.width = 768;
    canvas.height = 768;
    const ctx = canvas.getContext("2d");
    const img = new Image();
    img.onload = () => {
      if (!ctx) return;
      ctx.fillStyle = "#F5EDE0";
      ctx.fillRect(0, 0, 768, 768);
      ctx.drawImage(img, 64, 64, 640, 640);
      const pngUrl = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = pngUrl;
      a.download = `${team.name.replace(/[^a-z0-9-_]/gi, "_")}-thinkdo-qr.png`;
      a.click();
      toast.success("QR code PNG downloaded.");
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;
  };

  return (
    <Card className="p-5 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <QrCode className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="text-sm font-semibold text-[var(--text)]">
              Invite Teammates via Link or QR Code
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-subtle)]">
            Share the link or let teammates scan the QR code to join{" "}
            <span className="font-medium text-[var(--text)]">{team.name}</span> directly.
          </p>
        </div>
        {activeInvite ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="outline" onClick={handleCopy}>
              <Copy className="h-3.5 w-3.5" />
              Copy Link
            </Button>
            <Button size="sm" variant="outline" onClick={() => void handleShare()}>
              <Share2 className="h-3.5 w-3.5" />
              Share
            </Button>
            <Button size="sm" onClick={handleDownloadQr}>
              <Download className="h-3.5 w-3.5" />
              Save QR
            </Button>
          </div>
        ) : null}
      </div>

      {activeInvite ? (
        <div className="flex flex-col md:flex-row items-center md:items-start gap-5 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4">
          {/* QR Code */}
          <div
            ref={qrRef}
            onClick={() => setShowQrModal((v) => !v)}
            title="Scan with phone camera"
            className={cn(
              "shrink-0 rounded-xl border-2 border-[var(--accent)]/30 bg-[#F5EDE0] p-3 shadow-xs cursor-pointer transition-transform",
              showQrModal ? "scale-105" : ""
            )}
          >
            <QRCodeSVG
              value={inviteUrl}
              size={148}
              level="M"
              bgColor="#F5EDE0"
              fgColor="#302622"
            />
          </div>

          <div className="flex-1 min-w-0 w-full space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-[var(--text)]">
                {activeInvite.label}
              </span>
              <Badge className={ROLE_META[activeInvite.role].badgeClass}>
                {ROLE_META[activeInvite.role].label}
              </Badge>
              <span className="text-[11px] text-[var(--text-subtle)] tabular-nums">
                {activeInvite.uses_count} joined
                {activeInvite.expires_at
                  ? ` · Expires ${new Date(activeInvite.expires_at).toLocaleDateString()}`
                  : " · Never expires"}
              </span>
            </div>

            <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
              <Link2 className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
              <input
                readOnly
                value={inviteUrl}
                onFocus={(e) => e.currentTarget.select()}
                aria-label="Invite link URL"
                className="flex-1 min-w-0 bg-transparent font-mono text-[11px] text-[var(--text)] focus:outline-none"
              />
            </div>

            {activeInvites.length > 1 ? (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {activeInvites.map((inv) => (
                  <div
                    key={inv.id}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px]",
                      inv.id === activeInvite.id
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)] font-medium"
                        : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)]"
                    )}
                  >
                    <button
                      onClick={() => setSelectedId(inv.id)}
                      className="cursor-pointer"
                    >
                      {inv.label}
                    </button>
                    {canManage ? (
                      <button
                        onClick={() => void handleRevoke(inv.id)}
                        title="Revoke invite"
                        className="ml-0.5 text-[var(--text-subtle)] hover:text-[var(--danger)] cursor-pointer"
                      >
                        <Ban className="h-3 w-3" />
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : canManage ? (
              <button
                onClick={() => void handleRevoke(activeInvite.id)}
                className="inline-flex items-center gap-1 text-[11px] text-[var(--text-subtle)] hover:text-[var(--danger)] cursor-pointer"
              >
                <Ban className="h-3 w-3" />
                Revoke this invite link
              </button>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-6 text-center text-xs text-[var(--text-subtle)]">
          No active invite links yet. Generate one below to create a shareable link and QR code.
        </div>
      )}

      {canManage ? (
        <form
          onSubmit={handleCreateInvite}
          className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-3 border-t border-[var(--border)]"
        >
          <Input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Label (e.g., Design Team)"
            className="h-8 text-xs"
          />
          <Select
            value={role}
            onChange={(e) => setRole(e.target.value as "team_member" | "project_manager")}
            className="h-8 text-xs"
          >
            <option value="team_member">Join as Team Member</option>
            <option value="project_manager">Join as Project Manager</option>
          </Select>
          <Select
            value={expiryDays}
            onChange={(e) => setExpiryDays(e.target.value)}
            className="h-8 text-xs"
          >
            <option value="1">Expires in 24 hours</option>
            <option value="7">Expires in 7 days</option>
            <option value="30">Expires in 30 days</option>
            <option value="never">Never expires</option>
          </Select>
          <Button type="submit" size="sm" disabled={creating}>
            <Plus className="h-3.5 w-3.5" />
            New Invite Link
          </Button>
        </form>
      ) : null}
    </Card>
  );
}
