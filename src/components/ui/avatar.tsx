"use client";

import { cn, getAvatarColor, getInitials } from "@/lib/utils";
import type { UserProfile } from "@/types/database";

export function Avatar({
  user,
  size = "sm",
  className,
}: {
  user?: Pick<UserProfile, "id" | "full_name" | "avatar_url"> | null;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}) {
  const sizes = {
    xs: "h-5 w-5 text-[9px]",
    sm: "h-7 w-7 text-[11px]",
    md: "h-9 w-9 text-xs",
    lg: "h-12 w-12 text-sm",
  };

  if (!user) {
    return (
      <span
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--surface-muted)] text-[var(--text-subtle)] font-medium",
          sizes[size],
          className
        )}
      >
        ?
      </span>
    );
  }

  if (user.avatar_url) {
    return (
      <img
        src={user.avatar_url}
        alt={user.full_name}
        title={user.full_name}
        className={cn(
          "shrink-0 rounded-full object-cover ring-1 ring-[var(--border)]",
          sizes[size],
          className
        )}
      />
    );
  }

  return (
    <span
      title={user.full_name}
      style={{ backgroundColor: getAvatarColor(user.id || user.full_name) }}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white ring-1 ring-white/20",
        sizes[size],
        className
      )}
    >
      {getInitials(user.full_name)}
    </span>
  );
}

export function AvatarStack({
  users,
  max = 3,
  size = "xs",
}: {
  users: Array<Pick<UserProfile, "id" | "full_name" | "avatar_url">>;
  max?: number;
  size?: "xs" | "sm";
}) {
  if (users.length === 0) {
    return <span className="text-xs text-[var(--text-subtle)]">Unassigned</span>;
  }
  const visible = users.slice(0, max);
  const rest = users.length - visible.length;
  return (
    <div className="flex items-center -space-x-1.5">
      {visible.map((u) => (
        <Avatar
          key={u.id}
          user={u}
          size={size}
          className="ring-2 ring-[var(--surface)]"
        />
      ))}
      {rest > 0 ? (
        <span
          className={cn(
            "inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--surface-muted)] text-[var(--text-muted)] font-semibold ring-2 ring-[var(--surface)]",
            size === "xs" ? "h-5 w-5 text-[9px]" : "h-7 w-7 text-[10px]"
          )}
        >
          +{rest}
        </span>
      ) : null}
    </div>
  );
}
