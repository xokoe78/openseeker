import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requireUser } from "@/lib/auth";
import { Sidebar } from "@/components/sidebar";
import { aiEnabled } from "@/lib/ai";
import { feedLeft } from "@/lib/sources/feed";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const uid = user.id;
  const [b] = (await db.execute(sql`select
    (select count(*) from applications where user_id = ${uid} and status in ('manual','needs_info','failed'))::int as jobs,
    (select count(*) from emails where user_id = ${uid} and handled_at is null and kind in ('interview','assessment','offer','info_request'))::int as inbox,
    (select count(*) from interviews where user_id = ${uid} and status in ('scheduled','to_schedule') and (start_at is null or start_at > now()))::int as interviews,
    (select count(*) from tasks where user_id = ${uid} and status = 'todo' and assignee = 'human')::int as tasks`)) as unknown as Record<string, number>[];
  const feed = await feedLeft();
  return (
    <div className="min-h-dvh">
      <Sidebar user={{ name: user.name, email: user.email }} badges={b} feed={feed} mode={aiEnabled() ? "Autopilot" : "Agent mode"} />
      <main id="main" className="px-4 pb-10 pt-14 lg:ml-56 lg:px-8 lg:pt-6">
        <div className="mx-auto max-w-[1300px]">{children}</div>
      </main>
    </div>
  );
}
