import Link from "next/link";
import { and, asc, desc, eq, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { Badge, Card, Empty, Icon, PageHeader, cn } from "@/components/ui";
import { ago } from "@/lib/format";
import { Submit } from "@/components/submit";
import { add, finish } from "./actions";
import { me } from "../_lib";

const KIND_ICON: Record<string, string> = { answer: "CircleHelp", apply_manually: "MousePointerClick", reply: "Reply", interview: "CalendarDays", review: "Eye", todo: "ListTodo" };
const PRIO: Record<number, string> = { 1: "bg-red-500", 2: "bg-amber-400", 3: "bg-slate-300 dark:bg-slate-600" };

export default async function Tasks() {
  const { uid } = await me();
  const [open, done, agentQueue] = await Promise.all([
    db.select().from(schema.tasks).where(and(eq(schema.tasks.userId, uid), eq(schema.tasks.assignee, "human"), eq(schema.tasks.status, "todo"))).orderBy(asc(schema.tasks.priority), desc(schema.tasks.createdAt)),
    db.select().from(schema.tasks).where(and(eq(schema.tasks.userId, uid), eq(schema.tasks.assignee, "human"), ne(schema.tasks.status, "todo"))).orderBy(desc(schema.tasks.doneAt)).limit(30),
    db.select().from(schema.tasks).where(and(eq(schema.tasks.userId, uid), eq(schema.tasks.assignee, "agent"))).orderBy(asc(schema.tasks.status), desc(schema.tasks.createdAt)).limit(30),
  ]);
  const link = (t: typeof open[number]) => (t.kind === "answer" ? "/profile#answers" : t.applicationId ? `/applications/${t.applicationId}` : t.emailId ? "/inbox" : null);

  return (
    <>
      <PageHeader icon="ListTodo" title="Tasks" count={open.length} />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card title="For you" icon="UserRound" pad={false}>
            {open.length ? (
              <ul>
                {open.map((t) => (
                  <li key={t.id} className="row flex flex-wrap items-start gap-3 px-4 py-3">
                    <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", PRIO[t.priority] ?? PRIO[2])} aria-hidden />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-sm font-medium"><Icon name={KIND_ICON[t.kind] ?? "ListTodo"} size={14} className="text-faint" />
                        {link(t) ? <Link href={link(t)!} className="hover:text-accent">{t.title}</Link> : t.title}</div>
                      {t.description && <p className="mt-0.5 whitespace-pre-wrap text-xs text-muted">{t.description}</p>}
                      <p className="mt-0.5 text-[11px] text-faint">{ago(t.createdAt)}</p>
                    </div>
                    <form action={finish} className="flex items-center gap-1.5">
                      <input type="hidden" name="id" value={t.id} />
                      <input name="result" placeholder="Note (optional)" className="input w-40 py-1 text-xs" aria-label="Note" />
                      <Submit className="btn-sm" icon="Check">Done</Submit>
                      <Submit className="btn-sm btn-ghost" icon="X" name="drop" value="1">Drop</Submit>
                    </form>
                  </li>
                ))}
              </ul>
            ) : <Empty icon="Coffee" title="Nothing for you right now" />}
          </Card>
          {done.length > 0 && (
            <Card title="Done" icon="CircleCheck">
              <ul className="space-y-1.5 text-sm">{done.map((t) => <li key={t.id} className="flex gap-2 text-muted"><Icon name={t.status === "done" ? "Check" : "X"} size={14} className="mt-0.5" /><span className="flex-1 line-through">{t.title}</span>{t.result && <span className="text-xs">{t.result}</span>}</li>)}</ul>
            </Card>
          )}
        </div>
        <div className="space-y-5">
          <Card title="Add a task" icon="Plus">
            <form action={add} className="space-y-3">
              <input name="title" required className="input" placeholder="What needs doing" aria-label="Task" />
              <textarea name="description" className="input min-h-16" placeholder="Details (optional)" aria-label="Details" />
              <select name="assignee" className="input" aria-label="For"><option value="human">For me</option><option value="agent">For the agent</option></select>
              <Submit className="btn-primary" icon="Plus">Add</Submit>
            </form>
          </Card>
          <Card title="Agent's queue" icon="Sparkles">
            {agentQueue.length ? <ul className="space-y-2 text-xs">{agentQueue.map((t) => <li key={t.id} className="flex items-start gap-2"><Badge tone={t.status === "todo" ? "violet" : "slate"}>{t.status === "todo" ? "To do" : "Done"}</Badge><span className="flex-1">{t.title}{t.result && <span className="block text-faint">{t.result}</span>}</span></li>)}</ul> : <p className="text-xs text-faint">Empty.</p>}
          </Card>
        </div>
      </div>
    </>
  );
}
