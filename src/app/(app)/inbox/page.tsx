import Link from "next/link";
import { and, desc, eq, inArray, ne, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import { EMAIL_KINDS, SENT, byValue } from "@/lib/constants";
import { Badge, Card, Empty, Icon, PageHeader, cn } from "@/components/ui";
import { ago } from "@/lib/format";
import { Submit } from "@/components/submit";
import { correct, handled } from "./actions";
import { me } from "../_lib";

export default async function Inbox({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const { uid } = await me();
  const sp = await searchParams;
  const conds: SQL[] = [eq(schema.emails.userId, uid), ne(schema.emails.kind, "ignored")];
  if (sp.kind) conds.push(eq(schema.emails.kind, sp.kind));
  const [rows, apps, counts] = await Promise.all([
    db.select({ e: schema.emails, title: schema.jobs.title, company: schema.jobs.companyName }).from(schema.emails)
      .leftJoin(schema.applications, eq(schema.applications.id, schema.emails.applicationId))
      .leftJoin(schema.jobs, eq(schema.jobs.id, schema.applications.jobId))
      .where(and(...conds)).orderBy(desc(schema.emails.receivedAt)).limit(200),
    db.select({ id: schema.applications.id, title: schema.jobs.title, company: schema.jobs.companyName }).from(schema.applications)
      .innerJoin(schema.jobs, eq(schema.jobs.id, schema.applications.jobId))
      .where(and(eq(schema.applications.userId, uid), inArray(schema.applications.status, [...SENT, "manual"]))).orderBy(schema.jobs.companyName).limit(500),
    db.select({ kind: schema.emails.kind, n: sql<number>`count(*)::int` }).from(schema.emails).where(and(eq(schema.emails.userId, uid), ne(schema.emails.kind, "ignored"))).groupBy(schema.emails.kind),
  ]);
  const c = Object.fromEntries(counts.map((r) => [r.kind ?? "other", r.n])) as Record<string, number>;
  return (
    <>
      <PageHeader icon="Inbox" title="Inbox" count={rows.length}>
        <span className="text-xs text-muted">Job emails your agent read in your mailbox (if you allowed it).</span>
      </PageHeader>
      <nav className="mb-4 flex flex-wrap gap-1" aria-label="Email type">
        <Link href="/inbox" className={cn("rounded-lg px-2.5 py-1 text-xs font-medium", !sp.kind ? "bg-accent text-on-accent" : "border border-line bg-surface text-muted")}>All</Link>
        {EMAIL_KINDS.filter((k) => c[k.value]).map((k) => (
          <Link key={k.value} href={`/inbox?kind=${k.value}`} className={cn("rounded-lg px-2.5 py-1 text-xs font-medium", sp.kind === k.value ? "bg-accent text-on-accent" : "border border-line bg-surface text-muted")}>{k.label} <span className="num opacity-75">{c[k.value]}</span></Link>
        ))}
      </nav>
      <Card pad={false}>
        {rows.length ? (
          <ul>
            {rows.map(({ e, title, company }) => {
              const k = byValue(EMAIL_KINDS, e.kind);
              const open = !e.handledAt && ["interview", "assessment", "offer", "info_request"].includes(e.kind ?? "");
              return (
                <li key={e.id} className={cn("row px-4 py-3", open && "bg-amber-50/50 dark:bg-amber-500/5")}>
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <Badge tone={k.tone} icon={k.icon}>{k.label}</Badge>
                    <span className="font-medium">{e.fromName ?? e.fromAddr}</span>
                    {e.needsReply && <Badge tone="amber" icon="Reply">Reply needed</Badge>}
                    <span className="ml-auto text-xs text-faint">{ago(e.receivedAt)}</span>
                  </div>
                  <div className="mt-1 text-sm">{e.subject}</div>
                  <div className="mt-0.5 text-xs text-muted">{e.summary ?? e.snippet}</div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                    {e.applicationId ? <Link href={`/applications/${e.applicationId}`} className="inline-flex items-center gap-1 text-accent"><Icon name="Link" size={12} />{title} · {company}</Link> : <span className="text-faint">Not linked to an application</span>}
                    <details className="ml-auto">
                      <summary className="cursor-pointer text-muted">Correct</summary>
                      <form action={correct} className="mt-2 flex flex-wrap gap-2">
                        <input type="hidden" name="id" value={e.id} />
                        <select name="kind" defaultValue={e.kind ?? "other"} className="input w-44 py-1 text-xs" aria-label="Type">{EMAIL_KINDS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
                        <select name="applicationId" defaultValue={e.applicationId ?? "none"} className="input w-64 py-1 text-xs" aria-label="Application">
                          <option value="none">No application</option>
                          {apps.map((a) => <option key={a.id} value={a.id}>{a.company} · {a.title}</option>)}
                        </select>
                        <Submit className="btn-sm" icon="Check">Save</Submit>
                      </form>
                    </details>
                    {open && <form action={handled}><input type="hidden" name="id" value={e.id} /><Submit className="btn-sm btn-ghost" icon="Check">Done</Submit></form>}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : <Empty icon="Inbox" title="No job emails yet">When your agent reads your mailbox (if you allowed it), replies from employers show up here and update your applications.</Empty>}
      </Card>
    </>
  );
}
