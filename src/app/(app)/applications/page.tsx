import Link from "next/link";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { APP_STATUSES, BOARD, SENT, byValue } from "@/lib/constants";
import { Badge, Card, Empty, Icon, PageHeader, Status, TONES, cn } from "@/components/ui";
import { ago, dayShort } from "@/lib/format";
import { me } from "../_lib";

export default async function Applications({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { uid } = await me();
  const sp = await searchParams;
  const view = sp.view === "list" ? "list" : "board";
  const rows = await db.select({ a: schema.applications, j: schema.jobs }).from(schema.applications)
    .innerJoin(schema.jobs, eq(schema.jobs.id, schema.applications.jobId))
    .where(and(eq(schema.applications.userId, uid), inArray(schema.applications.status, [...SENT, "closed"])))
    .orderBy(desc(schema.applications.statusAt)).limit(1000);
  const sent = rows.filter((r) => r.a.appliedAt);

  return (
    <>
      <PageHeader icon="Send" title="Applications" count={sent.length}>
        <div className="inline-flex rounded-lg border border-line bg-surface p-0.5" role="group" aria-label="View">
          {[["board", "Board", "Columns3"], ["list", "List", "List"]].map(([k, l, i]) => (
            <Link key={k} href={`/applications?view=${k}`} className={cn("inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium", view === k ? "bg-accent text-on-accent" : "text-muted hover:text-ink")}><Icon name={i} size={13} />{l}</Link>
          ))}
        </div>
      </PageHeader>

      {!rows.length ? (
        <Card><Empty icon="Send" title="No applications sent yet">They appear here as soon as one goes out.</Empty></Card>
      ) : view === "board" ? (
        <div className="grid gap-3 overflow-x-auto pb-2 md:grid-cols-3 xl:grid-cols-6">
          {BOARD.map((s) => {
            const o = byValue(APP_STATUSES, s);
            const items = rows.filter((r) => (s === "rejected" ? ["rejected", "withdrawn", "closed"].includes(r.a.status) : s === "offer" ? ["offer", "hired"].includes(r.a.status) : r.a.status === s));
            return (
              <section key={s} className="min-w-56 rounded-xl border border-line bg-surface-2/60 p-2" aria-label={o.label}>
                <header className="mb-2 flex items-center gap-1.5 px-1 text-xs font-semibold">
                  <span className={cn("flex h-5 w-5 items-center justify-center rounded", TONES[o.tone])}><Icon name={o.icon} size={12} /></span>
                  {s === "rejected" ? "Closed" : o.label}<span className="num ml-auto font-normal text-faint">{items.length}</span>
                </header>
                <ul className="space-y-1.5">
                  {items.slice(0, 60).map(({ a, j }) => (
                    <li key={a.id}>
                      <Link href={`/applications/${a.id}`} className="block rounded-lg border border-line bg-surface p-2.5 text-xs transition hover:border-accent/50">
                        <div className="line-clamp-2 font-medium text-ink">{j.title}</div>
                        <div className="mt-0.5 truncate text-muted">{j.companyName}</div>
                        <div className="mt-1.5 flex items-center gap-1.5 text-faint">
                          {a.score != null && <span className="num">{a.score}</span>}
                          <span className="ml-auto">{a.appliedAt ? `sent ${dayShort(a.appliedAt)}` : ""}</span>
                        </div>
                        {s === "rejected" && a.status !== "rejected" && <Badge className="mt-1" tone="slate">{byValue(APP_STATUSES, a.status).label}</Badge>}
                      </Link>
                    </li>
                  ))}
                  {!items.length && <li className="px-1 py-3 text-center text-[11px] text-faint">—</li>}
                </ul>
              </section>
            );
          })}
        </div>
      ) : (
        <Card pad={false}>
          <div className="relative overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr><th className="th">Job</th><th className="th">Status</th><th className="th">Sent</th><th className="th">Last update</th><th className="th">Next step</th></tr></thead>
              <tbody>
                {rows.map(({ a, j }) => (
                  <tr key={a.id} className="row">
                    <td className="td"><Link href={`/applications/${a.id}`} className="font-medium hover:text-accent">{j.title}</Link><div className="text-xs text-muted">{j.companyName}</div></td>
                    <td className="td"><Status opts={APP_STATUSES} value={a.status} /></td>
                    <td className="td text-xs text-muted">{a.appliedAt ? dayShort(a.appliedAt) : "—"}</td>
                    <td className="td text-xs text-muted">{ago(a.statusAt)}</td>
                    <td className="td text-xs text-muted">{a.nextStep ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
