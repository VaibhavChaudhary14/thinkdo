"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Building2,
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
import { cn } from "@/lib/utils";

function AuthForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") || "/";

  const [mode, setMode] = React.useState<"login" | "register">(
    searchParams.get("mode") === "register" ? "register" : "login"
  );
  const [username, setUsername] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [fullName, setFullName] = React.useState("");
  const [whatsappNumber, setWhatsappNumber] = React.useState("");
  const [workspaceMode, setWorkspaceMode] = React.useState<"create" | "join">("create");
  const [workspaceName, setWorkspaceName] = React.useState("");
  const [workspaceCode, setWorkspaceCode] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [error, setError] = React.useState("");
  const [loading, setLoading] = React.useState(false);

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
    if (workspaceMode === "join" && !workspaceCode.trim()) {
      setError("Enter a workspace invite code to join an existing team.");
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
          workspace_mode: workspaceMode,
          workspace_name: workspaceMode === "create" ? workspaceName.trim() || undefined : undefined,
          workspace_code: workspaceMode === "join" ? workspaceCode.trim().toLowerCase() : undefined,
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
      <div className="fixed top-0 inset-x-0 flex h-1.5 border-b border-[var(--border)]" aria-hidden="true">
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
            {mode === "login" ? "Thinkdo" : "Create your account"}
          </h1>
          <p className="text-sm text-[var(--text-subtle)]">
            {mode === "login"
              ? "Private team workspace. Sign in with your username and password."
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

              {/* Workspace Choice */}
              <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-subtle)]">
                  Workspace
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setWorkspaceMode("create")}
                    className={cn(
                      "rounded-lg border px-2.5 py-2 text-xs font-medium cursor-pointer transition-colors",
                      workspaceMode === "create"
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                        : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)]"
                    )}
                  >
                    Create new workspace
                  </button>
                  <button
                    type="button"
                    onClick={() => setWorkspaceMode("join")}
                    className={cn(
                      "rounded-lg border px-2.5 py-2 text-xs font-medium cursor-pointer transition-colors",
                      workspaceMode === "join"
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                        : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)]"
                    )}
                  >
                    Join with invite code
                  </button>
                </div>
                {workspaceMode === "create" ? (
                  <div className="relative">
                    <Building2 className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-subtle)]" />
                    <Input
                      id="reg-ws-name"
                      name="workspace_name"
                      placeholder="Workspace name (optional)"
                      value={workspaceName}
                      onChange={(e) => setWorkspaceName(e.target.value)}
                      className="pl-9"
                    />
                  </div>
                ) : (
                  <Input
                    id="reg-ws-code"
                    name="workspace_code"
                    placeholder="Enter workspace code from your admin"
                    value={workspaceCode}
                    onChange={(e) => setWorkspaceCode(e.target.value)}
                    required
                  />
                )}
              </div>

              <Button type="submit" size="lg" className="w-full" disabled={loading}>
                <UserPlus className="h-4 w-4" />
                {loading ? "Creating account..." : "Create Account"}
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
