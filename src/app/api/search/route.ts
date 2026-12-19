import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") || "").trim();
  const projectId = searchParams.get("projectId") || "";
  const status = searchParams.get("status") || "";
  const priority = searchParams.get("priority") || "";

  if (!q && !projectId && !status && !priority) {
    return NextResponse.json({ projects: [], tasks: [], members: [], comments: [] });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const pattern = `%${q.replace(/[%_]/g, "\\$&")}%`;

  const projectsQuery = q
    ? supabase
        .from("projects")
        .select("id, name, status, priority, color, due_date")
        .or(`name.ilike.${pattern},description.ilike.${pattern},objective.ilike.${pattern}`)
        .limit(6)
    : Promise.resolve({ data: [] });

  let tasksBuilder = supabase
    .from("tasks")
    .select("id, title, project_id, parent_task_id, status, priority, due_date, projects(name, color)")
    .limit(15);

  if (q) {
    tasksBuilder = tasksBuilder.or(`title.ilike.${pattern},description.ilike.${pattern}`);
  }
  if (projectId) tasksBuilder = tasksBuilder.eq("project_id", projectId);
  if (status) tasksBuilder = tasksBuilder.eq("status", status);
  if (priority) tasksBuilder = tasksBuilder.eq("priority", priority);

  const membersQuery = q
    ? supabase
        .from("users")
        .select("id, full_name, username, designation, role, avatar_url")
        .or(`full_name.ilike.${pattern},username.ilike.${pattern},designation.ilike.${pattern}`)
        .limit(6)
    : Promise.resolve({ data: [] });

  const commentsQuery = q
    ? supabase
        .from("task_comments")
        .select("id, body, task_id, created_at, tasks(title, project_id)")
        .ilike("body", pattern)
        .order("created_at", { ascending: false })
        .limit(6)
    : Promise.resolve({ data: [] });

  const [projectsRes, tasksRes, membersRes, commentsRes] = await Promise.all([
    projectsQuery,
    tasksBuilder,
    membersQuery,
    commentsQuery,
  ]);

  return NextResponse.json({
    projects: projectsRes.data ?? [],
    tasks: tasksRes.data ?? [],
    members: membersRes.data ?? [],
    comments: commentsRes.data ?? [],
  });
}
