"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  MessageCircle,
  ShieldCheck,
  User,
  UserPlus,
} from "lucide-react";
import { Button, Input } from "@/components/ui/primitives";
import { StarMark } from "@/components/ui/star-mark";
import { cn, ROLE_META } from "@/lib/utils";
import type { UserRole } from "@/types/database";

function AuthForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") || "/";
  const inviteToken = (searchParams.get("invite") || "").trim();

  const [mode, setMode] = React.useState<"login" | "register">(
    inviteToken || searchParams.get("mode") === "register" ? "register" : "login"
  );
  const [username, setUsername] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [fullName, setFullName] = React.useState("");
  const [whatsappNumber, setWhatsappNumber] = React.useState("");
  const [workspaceName, setWorkspaceName] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [error, setError] = React.useState("");
  const [loading, setLoading] = React.useState(false);

  const [inviteInfo, setInviteInfo] = React.useState<{
    checking: boolean;
    valid: boolean;
    workspace_name?: string;
    role?: UserRole;
    error?: string;
  }>({ checking: Boolean(inviteToken), valid: false });

  React.useEffect(() => {
    if (!inviteToken) {
      setInviteInfo({ checking: false, valid: false });
      return;
    }
    let cancelled = false;
    setMode("register");
    setInviteInfo({ checking: true, valid: false });
    fetch(`/api/invites/preview?token=${encodeURIComponent(inviteToken)}`)
      .then(async (res) => {
        const data = (await res.json()) as {
          valid?: boolean;
          workspace_name?: string;
          role?: UserRole;
          error?: string;
        };
        if (cancelled) return;
        if (res.ok && data.valid) {
          setInviteInfo({
            checking: false,
            valid: true,
            workspace_name: data.workspace_name,
            role: data.role,
          });
        } else {
          setInviteInfo({
            checking: false,
            valid: false,
            error: data.error || "This invite link is invalid or expired.",
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setInviteInfo({
            checking: false,
            valid: false,
            error: "Could not verify invite link.",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [inviteToken]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim().toLowerCase(), password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Sign in failed.");
        return;
      }
      router.push(nextPath.startsWith("/") ? nextPath : "/");
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    if (inviteToken && !inviteInfo.valid) {
      setError(inviteInfo.error || "This invite link is no longer valid.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: fullName.trim(),
          username: username.trim().toLowerCase(),
          password,
          whatsapp_number: whatsappNumber.trim() || undefined,
          invite_token: inviteToken || undefined,
          workspace_name: inviteToken ? undefined : workspaceName.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not create account.");
        return;
      }
      if (data.signedIn) {
        router.push("/");
        router.refresh();
      } else {
        setMode("login");
        setPassword("");
        setConfirmPassword("");
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg)] px-4 py-10 relative overflow-hidden">
      {/* Subtle Old Library swatch accent bar at top */}
      <div
        className="fixed top-0 inset-x-0 flex h-1.5 border-b border-[var(--border)]"
        aria-hidden="true"
      >
        <span className="flex-1 bg-[#302622]" />
        <span className="flex-1 bg-[#67343A]" />
        <span className="flex-1 bg-[#9A704F]" />
        <span className="flex-1 bg-[#D4BE9D]" />
        <span className="flex-1 bg-[#EDE2CF]" />
      </div>

      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#67343A] text-[#EDE2CF] shadow-[0_6px_18px_rgba(48,38,34,0.22)]">
            <StarMark className="h-6 w-6" />
          </div>
          <h1 className="font-display text-4xl font-semibold tracking-tight text-[var(--text)]">
            {mode === "login"
              ? "Thinkdo"
              : inviteInfo.valid && inviteInfo.workspace_name
              ? `Join ${inviteInfo.workspace_name}`
              : "Create your account"}
          </h1>
          <p className="text-sm text-[var(--text-subtle)]">
            {mode === "login"
              ? "Private team workspace. Sign in with your username and password."
              : inviteInfo.valid
              ? "Create your username and password to join the team."
              : "Set up your account with a username and password. No Google login or email required."}
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[0_12px_36px_rgba(48,38,34,0.12)] space-y-5">
          {/* Mode Switcher */}
          <div className="grid grid-cols-2 rounded-lg bg-[var(--surface-muted)] p-1">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError("");
              }}
              className={cn(
                "rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                mode === "login"
                  ? "bg-[var(--surface)] text-[var(--text)] shadow-xs"
                  : "text-[var(--text-subtle)] hover:text-[var(--text)]"
              )}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("register");
                setError("");
              }}
              className={cn(
                "rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                mode === "register"
                  ? "bg-[var(--surface)] text-[var(--text)] shadow-xs"
                  : "text-[var(--text-subtle)] hover:text-[var(--text)]"
              )}
            >
              Create account
            </button>
          </div>

          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
              {error}
            </div>
          ) : null}

          {mode === "login" ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="login-username"
                  className="block text-xs font-medium text-[var(--text-muted)]"
                >
                  Username
                </label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-subtle)]" />
                  <Input
                    id="login-username"
                    name="username"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoFocus
                    placeholder="Enter your username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="pl-9"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="login-password"
                  className="block text-xs font-medium text-[var(--text-muted)]"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-subtle)]" />
                  <Input
                    id="login-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pl-9 pr-9"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-subtle)] hover:text-[var(--text)] cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <Button type="submit" size="lg" className="w-full" disabled={loading}>
                {loading ? "Signing in..." : "Sign in"}
              </Button>
            </form>
          ) : (
            <form onSubmit={handleRegister} className="space-y-3.5">
              {/* Invite Banner */}
              {inviteToken ? (
                inviteInfo.checking ? (
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-xs text-[var(--text-subtle)]">
                    Verifying workspace invite link...
                  </div>
                ) : inviteInfo.valid ? (
                  <div className="flex items-start gap-2.5 rounded-xl border border-[#3E5C45]/35 bg-[#3E5C45]/10 px-3 py-2.5 text-xs text-[#304A36] dark:text-[#BFD7C4]">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <div className="font-semibold">
                        You&apos;re invited to join {inviteInfo.workspace_name}
                      </div>
                      <div className="mt-0.5 opacity-85">
                        Role: {inviteInfo.role ? ROLE_META[inviteInfo.role].label : "Team Member"}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                    {inviteInfo.error}
                  </div>
                )
              ) : null}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="reg-fullname"
                    className="block text-xs font-medium text-[var(--text-muted)]"
                  >
                    Full Name
                  </label>
                  <Input
                    id="reg-fullname"
                    name="full_name"
                    autoFocus
                    placeholder="Your name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="reg-username"
                    className="block text-xs font-medium text-[var(--text-muted)]"
                  >
                    Username
                  </label>
                  <Input
                    id="reg-username"
                    name="username"
                    autoComplete="username"
                    autoCapitalize="none"
                    placeholder="e.g., alex_team"
                    value={username}
                    onChange={(e) => setUsername(e.target.value.toLowerCase())}
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="reg-password"
                    className="block text-xs font-medium text-[var(--text-muted)]"
                  >
                    Password
                  </label>
                  <Input
                    id="reg-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder="Min 8 characters"
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="reg-confirm"
                    className="block text-xs font-medium text-[var(--text-muted)]"
                  >
                    Confirm Password
                  </label>
                  <Input
                    id="reg-confirm"
                    name="confirm_password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder="Re-enter password"
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="reg-whatsapp"
                  className="block text-xs font-medium text-[var(--text-muted)]"
                >
                  Phone / Contact (Optional — link Telegram in Settings)
                </label>
                <div className="relative">
                  <MessageCircle className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-subtle)]" />
                  <Input
                    id="reg-whatsapp"
                    name="whatsapp_number"
                    placeholder="+919876543210"
                    value={whatsappNumber}
                    onChange={(e) => setWhatsappNumber(e.target.value)}
                    className="pl-9"
                  />
                </div>
              </div>

              {!inviteToken ? (
                <div className="space-y-1.5">
                  <label
                    htmlFor="reg-ws-name"
                    className="block text-xs font-medium text-[var(--text-muted)]"
                  >
                    New Workspace Name
                  </label>
                  <div className="relative">
                    <Building2 className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-subtle)]" />
                    <Input
                      id="reg-ws-name"
                      name="workspace_name"
                      placeholder="e.g., Studio Ops"
                      value={workspaceName}
                      onChange={(e) => setWorkspaceName(e.target.value)}
                      className="pl-9"
                    />
                  </div>
                  <p className="text-[11px] text-[var(--text-subtle)]">
                    Joining an existing team? Open the invite link or scan your admin&apos;s QR code.
                  </p>
                </div>
              ) : null}

              <Button
                type="submit"
                size="lg"
                className="w-full"
                disabled={loading || (Boolean(inviteToken) && !inviteInfo.valid)}
              >
                <UserPlus className="h-4 w-4" />
                {loading
                  ? "Creating account..."
                  : inviteInfo.valid
                  ? `Join ${inviteInfo.workspace_name}`
                  : "Create Account"}
              </Button>
            </form>
          )}

          <div className="flex items-center gap-2 pt-3 border-t border-[var(--border)] text-[11px] text-[var(--text-subtle)]">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#3E5C45] dark:text-[#A3C2A8]" />
            <span>No Google login or email required. Workspaces stay private and isolated.</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <React.Suspense fallback={<div className="min-h-screen bg-[var(--bg)]" />}>
      <AuthForm />
    </React.Suspense>
  );
}
