import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { format, isToday, isTomorrow, isBefore, startOfDay, parseISO, isWithinInterval, addDays } from "date-fns";
import type { ProjectStatus, TaskPriority, TaskStatus, UserRole } from "@/types/database";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const INTERNAL_AUTH_DOMAIN = "users.thinkdo.internal";
export const USERNAME_REGEX = /^[a-z0-9._-]{3,32}$/;

export function usernameToEmail(username: string): string {
  return `${username.trim().toLowerCase()}@${INTERNAL_AUTH_DOMAIN}`;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function getAvatarColor(seed: string): string {
  const colors = [
    "#67343A", // oxblood
    "#9A704F", // tobacco
    "#302622", // walnut
    "#524036", // deep umber
    "#3E5C45", // library sage
    "#7A494E", // muted rosewood
    "#825C3E", // cognac
    "#4E433B", // espresso
  ];
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return colors[hash % colors.length];
}

export function generateTempPassword(length = 12): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%&*";
  const all = upper + lower + digits + symbols;
  const pick = (pool: string) => {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return pool[arr[0] % pool.length];
  };
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  for (let i = chars.length; i < length; i++) {
    chars.push(pick(all));
  }
  return chars.sort(() => {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return (arr[0] % 3) - 1;
  }).join("");
}

export function formatShortDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "No date";
  try {
    const d = dateStr.length === 10 ? parseISO(dateStr) : new Date(dateStr);
    if (isToday(d)) return "Today";
    if (isTomorrow(d)) return "Tomorrow";
    return format(d, "d MMM yyyy");
  } catch {
    return dateStr;
  }
}

export function formatWhatsappDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "No deadline set";
  try {
    const d = dateStr.length === 10 ? parseISO(dateStr) : new Date(dateStr);
    return format(d, "d MMMM yyyy");
  } catch {
    return dateStr;
  }
}

export function isDateOverdue(dateStr: string | null | undefined, status?: TaskStatus): boolean {
  if (!dateStr || status === "completed") return false;
  try {
    const d = dateStr.length === 10 ? parseISO(dateStr) : new Date(dateStr);
    return isBefore(startOfDay(d), startOfDay(new Date()));
  } catch {
    return false;
  }
}

export function isDateDueToday(dateStr: string | null | undefined): boolean {
  if (!dateStr) return false;
  try {
    const d = dateStr.length === 10 ? parseISO(dateStr) : new Date(dateStr);
    return isToday(d);
  } catch {
    return false;
  }
}

export function isDateDueTomorrow(dateStr: string | null | undefined): boolean {
  if (!dateStr) return false;
  try {
    const d = dateStr.length === 10 ? parseISO(dateStr) : new Date(dateStr);
    return isTomorrow(d);
  } catch {
    return false;
  }
}

export function isDateInNextDays(dateStr: string | null | undefined, days = 7): boolean {
  if (!dateStr) return false;
  try {
    const d = startOfDay(dateStr.length === 10 ? parseISO(dateStr) : new Date(dateStr));
    const today = startOfDay(new Date());
    return isWithinInterval(d, { start: today, end: addDays(today, days) });
  } catch {
    return false;
  }
}

export const ROLE_META: Record<UserRole, { label: string; badgeClass: string }> = {
  admin: {
    label: "Admin",
    badgeClass: "bg-[#67343A]/12 text-[#67343A] border-[#67343A]/30 dark:bg-[#8F4750]/25 dark:text-[#ECD0D3] dark:border-[#A65761]/40",
  },
  project_manager: {
    label: "Project Manager",
    badgeClass: "bg-[#9A704F]/15 text-[#6F4C31] border-[#9A704F]/35 dark:bg-[#9A704F]/25 dark:text-[#E7CCA9] dark:border-[#C09169]/40",
  },
  team_member: {
    label: "Team Member",
    badgeClass: "bg-[#D4BE9D]/35 text-[#4F3D34] border-[#C4A882] dark:bg-[#4D3E36]/60 dark:text-[#D4BE9D] dark:border-[#6E5648]",
  },
};

export const PROJECT_STATUS_META: Record<ProjectStatus, { label: string; badgeClass: string }> = {
  planning: {
    label: "Planning",
    badgeClass: "bg-[#9A704F]/15 text-[#6F4C31] border-[#9A704F]/35 dark:bg-[#9A704F]/25 dark:text-[#E7CCA9] dark:border-[#C09169]/40",
  },
  not_started: {
    label: "Not Started",
    badgeClass: "bg-[#D4BE9D]/35 text-[#524036] border-[#C4A882] dark:bg-[#4D3E36]/60 dark:text-[#D4BE9D] dark:border-[#6E5648]",
  },
  active: {
    label: "Active",
    badgeClass: "bg-[#3E5C45]/12 text-[#334D39] border-[#3E5C45]/30 dark:bg-[#3E5C45]/30 dark:text-[#B9D4BE] dark:border-[#5D8066]/45",
  },
  on_hold: {
    label: "On Hold",
    badgeClass: "bg-[#B37E38]/15 text-[#7C541F] border-[#B37E38]/35 dark:bg-[#B37E38]/25 dark:text-[#ECCEA1] dark:border-[#C89B5B]/40",
  },
  completed: {
    label: "Completed",
    badgeClass: "bg-[#67343A]/12 text-[#67343A] border-[#67343A]/30 dark:bg-[#8F4750]/25 dark:text-[#ECD0D3] dark:border-[#A65761]/40",
  },
  archived: {
    label: "Archived",
    badgeClass: "bg-[#302622]/10 text-[#524036] border-[#B89D76] dark:bg-[#3D302A] dark:text-[#B69A79] dark:border-[#4D3E36]",
  },
};

export const TASK_PRIORITY_META: Record<TaskPriority, { label: string; dot: string; badgeClass: string; rank: number }> = {
  urgent: {
    label: "Urgent",
    dot: "bg-[#67343A] dark:bg-[#D07A84]",
    badgeClass: "bg-[#67343A]/14 text-[#67343A] border-[#67343A]/35 dark:bg-[#8F4750]/30 dark:text-[#F0CFD3] dark:border-[#B5656F]/45",
    rank: 0,
  },
  high: {
    label: "High",
    dot: "bg-[#9A704F] dark:bg-[#D4A477]",
    badgeClass: "bg-[#9A704F]/18 text-[#6E492D] border-[#9A704F]/40 dark:bg-[#9A704F]/30 dark:text-[#EED3B2] dark:border-[#C09169]/45",
    rank: 1,
  },
  medium: {
    label: "Medium",
    dot: "bg-[#B8945E] dark:bg-[#D4BE9D]",
    badgeClass: "bg-[#D4BE9D]/40 text-[#5A4330] border-[#BEA077] dark:bg-[#5B493C]/65 dark:text-[#E5D2B5] dark:border-[#7B624F]",
    rank: 2,
  },
  low: {
    label: "Low",
    dot: "bg-[#8A7565] dark:bg-[#A6907E]",
    badgeClass: "bg-[#302622]/8 text-[#5C493D] border-[#C9B394] dark:bg-[#3D302A] dark:text-[#C8B297] dark:border-[#59483E]",
    rank: 3,
  },
};

export const TASK_STATUS_META: Record<TaskStatus, { label: string; badgeClass: string; columnColor: string }> = {
  backlog: {
    label: "Backlog",
    badgeClass: "bg-[#302622]/8 text-[#524036] border-[#C9B394] dark:bg-[#3D302A] dark:text-[#C8B297] dark:border-[#59483E]",
    columnColor: "border-t-[#8A7565]",
  },
  to_do: {
    label: "To Do",
    badgeClass: "bg-[#D4BE9D]/42 text-[#4F3D34] border-[#BDA078] dark:bg-[#574539]/65 dark:text-[#E5D2B5] dark:border-[#7A614D]",
    columnColor: "border-t-[#B89D76]",
  },
  in_progress: {
    label: "In Progress",
    badgeClass: "bg-[#9A704F]/16 text-[#6E492D] border-[#9A704F]/40 dark:bg-[#9A704F]/28 dark:text-[#EED3B2] dark:border-[#C09169]/45",
    columnColor: "border-t-[#9A704F]",
  },
  under_review: {
    label: "Under Review",
    badgeClass: "bg-[#7A494E]/15 text-[#67343A] border-[#7A494E]/35 dark:bg-[#7A494E]/30 dark:text-[#EBCAD0] dark:border-[#A46870]/45",
    columnColor: "border-t-[#7A494E]",
  },
  blocked: {
    label: "Blocked",
    badgeClass: "bg-[#67343A]/16 text-[#5B2329] border-[#67343A]/45 dark:bg-[#8F4750]/35 dark:text-[#F4D0D4] dark:border-[#B5656F]/55",
    columnColor: "border-t-[#67343A]",
  },
  completed: {
    label: "Completed",
    badgeClass: "bg-[#3E5C45]/14 text-[#304A36] border-[#3E5C45]/35 dark:bg-[#3E5C45]/32 dark:text-[#BFD7C4] dark:border-[#5E8267]/45",
    columnColor: "border-t-[#3E5C45]",
  },
};

export const TASK_STATUS_ORDER: TaskStatus[] = [
  "backlog",
  "to_do",
  "in_progress",
  "under_review",
  "blocked",
  "completed",
];

export const TASK_PRIORITY_ORDER: TaskPriority[] = ["urgent", "high", "medium", "low"];

export const PROJECT_COLORS = [
  "#67343A", // oxblood
  "#9A704F", // tobacco
  "#302622", // walnut
  "#3E5C45", // library sage
  "#825C3E", // cognac
  "#7A494E", // rosewood
  "#5D4B3C", // espresso
  "#B08C5E", // aged brass
];

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatActionLabel(action: string): string {
  const map: Record<string, string> = {
    created_task: "created task",
    updated_task: "updated task",
    completed_task: "completed",
    reopened_task: "reopened",
    assigned_task: "assigned",
    reassigned_task: "reassigned",
    changed_deadline: "updated deadline for",
    updated_status: "changed status on",
    created_project: "created project",
    updated_project: "updated project",
    added_comment: "commented on",
    uploaded_attachment: "attached a file to",
    created_user: "added team member",
    updated_user: "updated member",
    reset_password: "reset password for",
    activated_user: "activated account",
    deactivated_user: "deactivated account",
  };
  return map[action] ?? action.replace(/_/g, " ");
}

export function getAllowedNextStatuses(
  current: TaskStatus,
  role: UserRole
): TaskStatus[] {
  if (role === "admin" || role === "project_manager") {
    return TASK_STATUS_ORDER;
  }
  const map: Record<TaskStatus, TaskStatus[]> = {
    backlog: ["backlog", "to_do", "in_progress", "blocked"],
    to_do: ["to_do", "in_progress", "under_review", "blocked"],
    in_progress: ["in_progress", "under_review", "blocked", "completed"],
    under_review: ["under_review", "in_progress", "blocked", "completed"],
    blocked: ["blocked", "to_do", "in_progress", "under_review"],
    completed: ["completed"],
  };
  return map[current] ?? TASK_STATUS_ORDER;
}

export function canTransitionTaskStatus(
  from: TaskStatus,
  to: TaskStatus,
  role: UserRole
): { allowed: boolean; reason?: string } {
  if (from === to) return { allowed: true };
  if (role === "admin" || role === "project_manager") return { allowed: true };
  if (from === "completed") {
    return {
      allowed: false,
      reason: "Only an Admin or Project Manager can reopen a completed task.",
    };
  }
  if (from === "backlog" && to === "completed") {
    return {
      allowed: false,
      reason: "Move the task to In Progress or Under Review before completing it.",
    };
  }
  if (to === "backlog") {
    return {
      allowed: false,
      reason: "Tasks cannot move backward into Backlog.",
    };
  }
  if ((from === "in_progress" || from === "under_review") && to === "to_do") {
    return {
      allowed: false,
      reason: "Only an Admin or Project Manager can move an active task back to To Do.",
    };
  }
  return { allowed: true };
}

export function formatActivityValue(value: string | null | undefined, fieldName?: string | null): string {
  if (!value) return "";
  if (fieldName === "status" && value in TASK_STATUS_META) {
    return TASK_STATUS_META[value as TaskStatus].label;
  }
  if (fieldName === "priority" && value in TASK_PRIORITY_META) {
    return TASK_PRIORITY_META[value as TaskPriority].label;
  }
  if (fieldName === "due_date" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return formatShortDate(value);
  }
  return value;
}
