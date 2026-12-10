import Link from "next/link";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { WORKPLACES, byValue } from "@/lib/constants";
import { Badge, Card, Empty, Icon, PageHeader } from "@/components/ui";
import { ago, money } from "@/lib/format";
import { Submit } from "@/components/submit";
import { toggle } from "./actions";
import { me } from "../_lib";
import { searchStats } from "@/lib/services/stats";

export default async function Searches() {
  const { uid } = await me();
  const [rows, c] = await Promise.all([
    db.select().from(schema.searches).where(eq(schema.searches.userId, uid)).orderBy(schema.searches.priority),
    searchStats(uid),
  ]);
  return (
    <>
      <PageHeader icon="Search" title="Searches" count={rows.length}>
        <Link href="/searches/new" className="btn btn-primary"><Icon name="Plus" size={14} />New search</Link>
      </PageHeader>
      <p className="-mt-2 mb-4 text-xs text-muted">Active searches look for new jobs every few hours (Settings) and only keep jobs posted within each search&apos;s window. Lower priority number = applied to first.</p>
      {rows.length ? (
        <div className="grid gap-3 md:grid-cols-2">
          {rows.map((s) => (
            <Card key={s.id}>
              <div className="flex items-start gap-3">
                <span className="num flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface-2 text-xs font-semibold">{s.priority}</span>
                <div className="min-w-0 flex-1">
                  <Link href={`/searches/${s.id}`} className="font-medium hover:text-accent">{s.name}</Link>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {s.workplace.map((w) => { const o = byValue(WORKPLACES, w); return <Badge key={w} tone={o.tone} icon={o.icon}>{o.label}</Badge>; })}
                    {s.mustMention.length > 0 && <Badge tone="violet">Mentions {s.mustMention.join(" / ")}</Badge>}
                    {s.maxCommuteMin && <Badge tone="slate">≤{s.maxCommuteMin} min</Badge>}
                    {s.minSalary && <Badge tone="slate">{money(s.minSalary, s.country, true)}+</Badge>}
                    <Badge tone="slate">{s.country}</Badge>
                  </div>
                  <Link href={`/searches/${s.id}#cv`} className={s.resume ? "mt-2 flex items-center gap-1 text-xs text-muted hover:text-accent" : "mt-2 flex items-center gap-1 text-xs font-medium text-amber-600"}><Icon name="FileUser" size={12} />{s.resume ? `Base CV: ${s.resume.headline ?? "set"}` : "No base CV yet: add one"}</Link>
                  {(() => {
                    const k = c.get(s.id);
                    const link = (tab: string, n: number, label: string, strong = false) => (
                      <Link href={`/jobs?tab=${tab}&search=${s.id}`} className={strong ? "font-medium text-ink hover:text-accent" : "hover:text-accent"}><span className="num">{n}</span> {label}</Link>
                    );
                    return (
                      <div className="mt-2 flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-muted">
                        {link("applied", k?.sent ?? 0, "applied", true)}<span aria-hidden>·</span>
                        {link("todo", k?.toApply ?? 0, "to apply")}<span aria-hidden>·</span>
                        {link("skipped", k?.skipped ?? 0, "skipped")}<span aria-hidden>·</span>
                        <span title="Every job this search has matched, whatever happened to it"><span className="num">{k?.found ?? 0}</span> matched</span><span aria-hidden>·</span>
                        <span>last run {ago(s.lastRunAt)}</span>
                      </div>
                    );
                  })()}
                </div>
                <form action={toggle}>
                  <input type="hidden" name="id" value={s.id} /><input type="hidden" name="active" value={s.active ? "0" : "1"} />
                  <Submit className={s.active ? "btn-sm btn-primary" : "btn-sm"} icon={s.active ? "Pause" : "Play"}>{s.active ? "On" : "Off"}</Submit>
                </form>
              </div>
            </Card>
          ))}
        </div>
      ) : <Card><Empty icon="Search" title="No searches yet"><Link href="/searches/new" className="text-accent">Create your first search</Link></Empty></Card>}
    </>
  );
}
