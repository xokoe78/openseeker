import Link from "next/link";
import { ActorChip, Card, Empty, Icon, PageHeader, cn } from "@/components/ui";
import { dateTime } from "@/lib/format";
import { searchLog } from "@/lib/services/log";
import { me } from "../_lib";

export default async function Log({ searchParams }: { searchParams: Promise<{ q?: string; actor?: string }> }) {
  const { uid } = await me();
  const sp = await searchParams;
  const rows = await searchLog(uid, { q: sp.q, actor: sp.actor, limit: 300 });
  const href = (actor?: string) => `/log?${new URLSearchParams(Object.entries({ q: sp.q, actor }).filter(([, v]) => v) as [string, string][])}`;
  return (
    <>
      <PageHeader icon="ScrollText" title="Log" count={rows.length}>
        <form action="/log" className="flex w-full gap-2 sm:w-auto">
          {sp.actor && <input type="hidden" name="actor" value={sp.actor} />}
          <input name="q" defaultValue={sp.q} placeholder="Search the log" className="input min-w-0 flex-1 py-1.5 sm:w-56 sm:flex-none" aria-label="Search the log" />
          <button className="btn"><Icon name="Search" size={14} /></button>
        </form>
      </PageHeader>
      <nav className="mb-4 flex gap-1" aria-label="Who">
        {[[undefined, "Everyone"], ["you", "You"], ["agent", "Agent"], ["auto", "Automatic"]].map(([k, l]) => (
          <Link key={l} href={href(k)} className={cn("rounded-lg px-2.5 py-1 text-xs font-medium", sp.actor === k ? "bg-accent text-on-accent" : "border border-line bg-surface text-muted")}>{l}</Link>
        ))}
      </nav>
      <Card pad={false}>
        {rows.length ? (
          <ul>
            {rows.map((r) => (
              <li key={r.id} className="row flex items-start gap-3 px-4 py-2.5 text-sm">
                <span className="w-32 shrink-0 text-xs text-faint">{dateTime(r.createdAt)}</span>
                <ActorChip actor={r.actor} />
                <div className="min-w-0 flex-1">
                  {r.applicationId ? <Link href={`/applications/${r.applicationId}`} className="hover:text-accent">{r.summary}</Link> : r.summary}
                  {r.why && <div className="text-xs text-muted">Why: {r.why}</div>}
                </div>
                <span className="hidden shrink-0 font-mono text-[11px] text-faint sm:block">{r.verb}{r.source ? ` · ${r.source}` : ""}</span>
              </li>
            ))}
          </ul>
        ) : <Empty icon="ScrollText" title="Nothing logged" />}
      </Card>
    </>
  );
}
