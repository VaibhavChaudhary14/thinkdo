<p align="left">
  <img src="public/thinkdo-logo.svg" width="56" height="56" alt="Thinkdo logo" />
</p>

# Thinkdo

Private collaborative team and project management platform designed for small internal teams. Replaces spreadsheet-based trackers with hierarchical task management, real-time workspace synchronization, internal username/password authentication, and Meta WhatsApp Cloud API notifications.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for schema, RLS, API routes, and security details.

## Tech Stack

- **Frontend**: Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, Lucide Icons, `next-themes`, `sonner`
- **Backend & Database**: Supabase (PostgreSQL, Auth, Realtime, Storage, Edge Functions)
- **Messaging**: Official Meta WhatsApp Cloud API (non-blocking, idempotent, webhook-verified)

## Getting Started (Clean Database — No Hardcoded Data)

No default users, projects, or tasks are hardcoded or pre-seeded.

1. Run the app:
   ```bash
   npm install
   npm run dev
   ```
2. Open `http://localhost:3000` (redirects to `/login`).
3. Switch to **Create account** and enter your name, username, password, and optional WhatsApp number.
   - Choose **Create new workspace** to start your own isolated workspace as **Admin**.
   - Share your **Workspace Invite Code** (visible on **Team**) so teammates can sign up under **Join with invite code**, or add accounts directly from **Team → Add Team Member**.

## Environment Variables

Copy `.env.example` to `.env.local` and configure:

- `NEXT_PUBLIC_SUPABASE_URL` — Supabase project URL
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — Supabase publishable key
- `NEXT_PUBLIC_APP_URL` — Base URL for links in notifications
- Optional Telegram Bot Notifications (server-side only):
  - `TELEGRAM_BOT_TOKEN`
  - `TELEGRAM_BOT_USERNAME` (without `@`)
  - `TELEGRAM_WEBHOOK_SECRET` (optional, for production webhook verification)
  - `TELEGRAM_REMINDER_CRON_SECRET` (optional, for scheduled deadline reminders)
  - `SUPABASE_SERVICE_ROLE_KEY` (required only for `/api/telegram/webhook` and `/api/telegram/reminders`)

When Telegram credentials are absent, all project and task workflows continue working normally and attempts are recorded as `not_configured` in **Notifications → Telegram Delivery Logs**.
