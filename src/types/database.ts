export type UserRole = "admin" | "project_manager" | "team_member";
export type ProjectStatus =
  | "planning"
  | "not_started"
  | "active"
  | "on_hold"
  | "completed"
  | "archived";
export type TaskPriority = "urgent" | "high" | "medium" | "low";
export type TaskStatus =
  | "backlog"
  | "to_do"
  | "in_progress"
  | "under_review"
  | "blocked"
  | "completed";
export type MilestoneStatus = "pending" | "in_progress" | "completed";
export type WhatsappDeliveryStatus =
  | "pending"
  | "queued"
  | "sent"
  | "delivered"
  | "read"
  | "failed"
  | "skipped"
  | "not_configured";

export interface Team {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export interface TeamMembership {
  id: string;
  user_id: string;
  team_id: string;
  role: UserRole;
  created_at: string;
  updated_at: string;
}

export interface WorkspaceOption {
  id: string;
  name: string;
  slug: string;
  role: UserRole;
}

export interface UserProfile {
  id: string;
  team_id: string;
  username: string;
  full_name: string;
  designation: string;
  avatar_url: string | null;
  whatsapp_number: string | null;
  whatsapp_opt_in: boolean;
  telegram_chat_id?: string | null;
  telegram_username?: string | null;
  telegram_opt_in?: boolean;
  is_super_admin?: boolean;
  role: UserRole;
  is_active: boolean;
  must_change_password: boolean;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface WorkspaceSettings {
  id: string;
  team_id: string;
  workspace_name: string;
  app_url: string;
  timezone: string;
  allow_member_project_creation: boolean;
  allow_member_reassign: boolean;
  whatsapp_enabled: boolean;
  whatsapp_reminder_hours_before: number;
  whatsapp_default_country_code: string;
  whatsapp_use_template: boolean;
  whatsapp_template_name: string | null;
  whatsapp_template_lang: string | null;
  telegram_enabled?: boolean;
  telegram_bot_username?: string | null;
  updated_at: string;
}

export interface Project {
  id: string;
  team_id: string;
  name: string;
  description: string;
  objective: string;
  owner_id: string | null;
  start_date: string | null;
  due_date: string | null;
  priority: TaskPriority;
  status: ProjectStatus;
  color: string;
  version: number;
  archived_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectRole {
  id: string;
  team_id: string;
  project_id: string | null;
  name: string;
  description: string;
  created_at: string;
}

export interface ProjectMember {
  id: string;
  team_id: string;
  project_id: string;
  user_id: string;
  project_role_id: string | null;
  responsibility: string;
  joined_at: string;
}

export interface ProjectMilestone {
  id: string;
  team_id: string;
  project_id: string;
  title: string;
  description: string;
  due_date: string | null;
  status: MilestoneStatus;
  sort_order: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Task {
  id: string;
  team_id: string;
  project_id: string;
  parent_task_id: string | null;
  title: string;
  description: string;
  created_by: string | null;
  start_date: string | null;
  due_date: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  position: number;
  version: number;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskAssignee {
  id: string;
  team_id: string;
  task_id: string;
  user_id: string;
  assigned_by: string | null;
  assigned_at: string;
}

export interface TaskDependency {
  id: string;
  team_id: string;
  task_id: string;
  depends_on_task_id: string;
  created_by: string | null;
  created_at: string;
}

export interface TaskChecklist {
  id: string;
  team_id: string;
  task_id: string;
  title: string;
  is_completed: boolean;
  position: number;
  completed_by: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskComment {
  id: string;
  team_id: string;
  task_id: string;
  author_id: string | null;
  body: string;
  edited_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskAttachment {
  id: string;
  team_id: string;
  project_id: string;
  task_id: string | null;
  uploaded_by: string | null;
  file_name: string;
  file_size: number;
  mime_type: string;
  storage_path: string;
  created_at: string;
}

export interface NotificationItem {
  id: string;
  team_id: string;
  user_id: string;
  actor_id: string | null;
  project_id: string | null;
  task_id: string | null;
  type: string;
  title: string;
  body: string;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface NotificationPreferences {
  user_id: string;
  team_id: string;
  whatsapp_task_assigned: boolean;
  whatsapp_task_reassigned: boolean;
  whatsapp_deadline_changed: boolean;
  whatsapp_deadline_reminder: boolean;
  whatsapp_urgent_task: boolean;
  whatsapp_project_announcements: boolean;
  telegram_task_assigned?: boolean;
  telegram_task_reassigned?: boolean;
  telegram_deadline_changed?: boolean;
  telegram_deadline_reminder?: boolean;
  telegram_urgent_task?: boolean;
  telegram_project_announcements?: boolean;
  updated_at: string;
}

export interface ActivityLog {
  id: string;
  team_id: string;
  project_id: string | null;
  task_id: string | null;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  field_name: string | null;
  old_value: string | null;
  new_value: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface TelegramMessageLog {
  id: string;
  team_id: string;
  recipient_user_id: string | null;
  project_id: string | null;
  task_id: string | null;
  event_type: string;
  idempotency_key: string;
  telegram_chat_id: string | null;
  payload_preview: string;
  provider_message_id: string | null;
  status: WhatsappDeliveryStatus;
  attempts: number;
  last_error: string | null;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface WorkspaceInvite {
  id: string;
  team_id: string;
  token: string;
  label: string;
  role: "team_member" | "project_manager";
  max_uses: number | null;
  uses_count: number;
  expires_at: string | null;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
}

export interface ProjectSheet {
  id: string;
  team_id: string;
  project_id: string;
  name: string;
  columns: string[];
  rows: string[][];
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface EnrichedTask extends Task {
  assignee_ids: string[];
  subtasks?: EnrichedTask[];
  project_name?: string;
  project_color?: string;
  checklist_total?: number;
  checklist_done?: number;
  dependency_ids?: string[];
  blocked_by_open_dep?: boolean;
}
