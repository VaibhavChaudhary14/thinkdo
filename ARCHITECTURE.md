# Thinkdo Architecture

Thinkdo is a private collaborative team and project management workspace for a small internal team (7-8 members), built with Next.js App Router, TypeScript, Tailwind CSS, Supabase (PostgreSQL, Auth, Realtime, Storage, Edge Functions), and Meta WhatsApp Cloud API.

## 1. Authentication & Security Model

- Users sign in with **username and password** only. No Google OAuth or email field appears in the UI.
- Normalized usernames (`^[a-z0-9._-]{3,32}$`) map internally to `<username>@users.thinkdo.internal` in Supabase Auth.
- Authorization uses `public.users.role` (`admin` | `project_manager` | `team_member`) and `public.users.is_active`, synced to `auth.users.raw_app_meta_data` (never `user_metadata`).
- Deactivating a user flips `public.users.is_active = false` (immediately blocking every RLS query via `private.current_team_id()`) and bans the auth account in Supabase Auth (`ban_duration`).
- Privileged account actions (create member, reset password, update role, activate/deactivate) run inside the `admin-users` Supabase Edge Function (`verify_jwt: true`), where `SUPABASE_SERVICE_ROLE_KEY` stays server-only.
- Login rate limiting uses an in-memory sliding window per IP and username in the sign-in endpoint.

## 2. Database Schema & Workspace Isolation

All 17 tables live in `public` with RLS enabled and UUID primary keys. `private` holds `SECURITY DEFINER` RLS helpers (`current_team_id`, `current_user_role`, `is_admin`, `is_manager_or_admin`, `can_create_project`) plus `auth_attempts`.

- **Workspace & Access**: `teams`, `users`, `workspace_settings`, `notification_preferences`
- **Projects**: `projects`, `project_roles`, `project_members`, `project_milestones`
- **Tasks**: `tasks` (self-referencing `parent_task_id`), `task_assignees`, `task_dependencies`, `task_checklists`, `task_comments`, `task_attachments`
- **Collaboration & Messaging**: `notifications`, `activity_logs`, `whatsapp_message_logs`
- **Views (`security_invoker = true`)**: `task_progress_view`, `project_progress_view`

Every collaborative entity has `team_id` scoped by RLS to `private.current_team_id()`. Both `projects` and `tasks` maintain a `version` column bumped by a `BEFORE UPDATE` trigger for optimistic concurrency control, preventing silent overwrites during simultaneous edits.

## 3. Roles & Permissions

- **Admin**: Manages users (create, reset password, deactivate, assign role), edits workspace settings, configures/retries WhatsApp alerts, deletes projects, and performs all PM/Member actions.
- **Project Manager**: Creates and manages projects, project roles, milestones, tasks, and timelines.
- **Team Member**: Views and collaboratively edits projects, major tasks, subtasks, checklists, comments, attachments, and statuses inside the team workspace. Project creation and task reassignment follow workspace settings.

## 4. Application Routes

| Route | Purpose |
| --- | --- |
| `/login` | Username + password sign-in |
| `/` | Team dashboard (KPIs, Today's Priorities, Upcoming 7 Days, Active Projects, Activity, Notifications) |
| `/projects` | Project directory with status filtering and creation |
| `/projects/[projectId]` | Project workspace (Overview, Hierarchical Tasks, Kanban, Timeline, Milestones, Members, Attachments, Activity) |
| `/my-work` | Work Planner (Today, Tomorrow, This Week, Upcoming, Overdue, Completed; List/Calendar/Team Workload) |
| `/calendar` | Team monthly & weekly deadline calendar |
| `/team` | Team directory, workload overview, and Admin user management |
| `/notifications` | In-app notifications and Admin WhatsApp delivery log |
| `/settings` | Profile, WhatsApp notification preferences, Workspace settings (Admin), Password change |

API routes:
- `POST /api/auth/login` — Rate-limited username + password login
- `POST /api/auth/logout` — Clears session cookie
- `GET /api/search` — Fast cross-entity search across projects, tasks, subtasks, members, comments
- `POST /api/attachments/upload` — Validated upload to private `attachments` bucket
- `GET /api/attachments/[id]` — Authenticated signed download URL redirect
- `GET|POST /api/whatsapp/webhook` — Official Meta webhook verification and HMAC-SHA256 verified delivery updates
- `POST /api/whatsapp/send` — Admin test send and failed message retry
- `POST /api/whatsapp/reminders` — Idempotent deadline reminder dispatcher (bearer secret protected)

## 5. WhatsApp Cloud API Integration

- Uses Meta Graph API (`https://graph.facebook.com/{version}/{phone_number_id}/messages`).
- Supports both approved template messages and plain text messages (for active 24h windows / testing).
- Logs every attempt in `whatsapp_message_logs` with a unique `idempotency_key` to prevent duplicates.
- When credentials are absent, logs `status = 'not_configured'` and lets task creation/assignment proceed normally.
- Retries use exponential backoff (`next_retry_at`) and can also be re-sent manually from `/notifications`.

## 6. Key Risks & Mitigations

- **Silent concurrent overwrites**: Optimistic locking via `tasks.version` and `projects.version` surfaces a conflict toast and refreshes latest state.
- **Cross-workspace ID tampering**: RLS validates `team_id = private.current_team_id()` on every table and storage object path prefix.
- **Deactivated user with live JWT**: `private.current_team_id()` checks `public.users.is_active = true` on every query, and the Auth user is banned immediately.
- **WhatsApp downtime or missing config**: Non-blocking delivery with persistent `whatsapp_message_logs` and idempotency keys.
