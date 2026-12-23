import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { SuperAdminView } from "@/components/super-admin-view";

export default async function SuperAdminPage() {
  const session = await requireSession();
  if (!session.profile.is_super_admin) {
    redirect("/");
  }
  return <SuperAdminView />;
}
