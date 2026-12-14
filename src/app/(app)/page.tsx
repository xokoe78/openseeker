import Link from "next/link";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { APP_STATUSES, SENT } from "@/lib/constants";
import { ActorChip, Badge, Card, Empty, Icon, Kpi, PageHeader, cn } from "@/components/ui";
import { ago } from "@/lib/format";
import { getProfile, getSettings, userTz } from "@/lib/services/profile";
import { dailyStats } from "@/lib/services/pipeline";
import { feedKey } from "@/lib/sources/feed";
import { daysAgo, localNow } from "@/lib/time";
import { feedOffer } from "@/lib/services/offer";
import { FeedOffer } from "./feed-offer";
import { me } from "./_lib";
import { searchStats, sentSince, type SearchStats } from "@/lib/services/stats";

export default async function Overview({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { u, uid } = await me();
  const sp = await searchParams;
  const weekAgo = daysAgo(7);
  const [p, st, searches, cvs, feed, daily, counts, week, tasks, recent, allSearches, bySearch, offer] = await Promise.all([
    getProfile(uid), getSettings(uid),
    db.select({ n: sql<number>`count(*)::int` }).from(schema.searches).where(and(eq(schema.searches.userId, uid), eq(schema.searches.active, true))),
    db.select({ total: sql<number>`count(*)::int`, missing: sql<number>`count(*) filter (where ${schema.searches.resume} is null)::int` }).from(schema.searches).where(and(eq(schema.searches.userId, uid), eq(schema.searches.active, true))),
    feedKey(),
    dailyStats(uid).catch(() => ({ appliedToday: 0, cap: null })),
    db.select({ status: schema.applications.status, n: sql<number>`count(*)::int` }).from(schema.applications).where(eq(schema.applications.userId, uid)).groupBy(schema.applications.status),
    db.select({ n: sql<number>`count(*)::int` }).from(schema.applications).where(and(eq(schema.applications.userId, uid), gte(schema.applications.appliedAt, weekAgo))),
    db.select().from(schema.tasks).where(and(eq(schema.tasks.userId, uid), eq(schema.tasks.status, "todo"), eq(schema.tasks.assignee, "human"))).orderBy(schema.tasks.priority, desc(schema.tasks.createdAt)).limit(8),
    db.select().from(schema.activities).where(eq(schema.activities.userId, uid)).orderBy(desc(schema.activities.createdAt)).limit(12),
    db.select({ id: schema.searches.id, name: schema.searches.name, priority: schema.searches.priority, active: schema.searches.active }).from(schema.searches).where(eq(schema.searches.userId, uid)).orderBy(schema.searches.priority),
    searchStats(uid),
    feedOffer(uid),
  ]);
  // Search filter.
  const sel = allSearches.find((x) => x.id === sp.search) ?? null;
  const selStats = sel ? bySearch.get(sel.id) : null;
  const sentToday = sel ? await sentSince(uid, localNow(await userTz(uid)).midnight, sel.id) : daily.appliedToday;
  const jobsHref = (tab: string) => `/jobs?tab=${tab}${sel ? `&search=${sel.id}` : ""}`;
  const c = Object.fromEntries(counts.map((r) => [r.status, r.n])) as Record<string, number>;
  const sum = (ks: string[]) => ks.reduce((a, k) => a + (c[k] ?? 0), 0);

  const steps = [
    { done: cvs[0].missing === 0 && cvs[0].total > 0, label: "A base CV on each active search", href: "/searches" },
    { done: !!(p.phone && p.rightToWork && p.noticePeriod), label: "Phone, right to work and notice period", href: "/profile" },
    { done: searches[0].n > 0, label: "At least one search switched on", href: "/searches" },
    { done: !!feed, label: "Optional: the Feed (LinkedIn, Indeed, recruiters)", href: "/settings#feed" },
    { done: st.autoApply, label: "Optional: send without asking me", href: "/settings" },
  ];
  const todo = steps.filter((s) => !s.done).length;

  return (
    <>
      <PageHeader icon="LayoutDashboard" title={`Hello ${p.firstName ?? u.name.split(" ")[0]}`}>
        <Link href="/jobs" className="btn"><Icon name="BriefcaseBusiness" size={14} />Jobs</Link>
      </PageHeader>

      {sp.welcome && (
        <div role="status" className="mb-5 rounded-xl border border-accent/30 bg-accent-soft px-4 py-3 text-sm">
          <p className="font-medium text-accent"><Icon name="PartyPopper" size={15} className="mr-1.5 inline" />You&apos;re set up.</p>
          <p className="mt-1 text-muted">Go back to your AI agent and say <b>“done”</b>: it runs your first search and shows you the best matches. Or press <Link href="/searches" className="underline">Run now</Link> on your search.</p>
        </div>
      )}
      {todo > 0 && (
        <Card title={`Get set up (${steps.length - todo}/${steps.length})`} icon="ListChecks" className="mb-5">
          <ul className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
            {steps.map((s) => (
              <li key={s.label}>
                <Link href={s.href} className={cn("flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm transition hover:border-accent/50", s.done && "text-faint line-through")}>
                  <Icon name={s.done ? "CircleCheck" : "Circle"} size={15} className={s.done ? "text-green-600" : "text-faint"} />{s.label}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <nav className="mb-3 flex flex-wrap gap-1" aria-label="Filter by search">
        {[{ id: "", name: "All searches" }, ...allSearches].map((x) => {
          const on = (sel?.id ?? "") === x.id;
          return (
            <Link key={x.id || "all"} href={x.id ? `/?search=${x.id}` : "/"} aria-current={on ? "page" : undefined}
              className={cn("rounded-lg px-2.5 py-1 text-xs font-medium transition", on ? "bg-accent text-on-accent" : "border border-line bg-surface text-muted hover:text-ink")}>{x.name}</Link>
          );
        })}
      </nav>

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi icon="Send" label="Applied today" value={sentToday} tone="indigo" href={jobsHref("applied")} />
        <Kpi icon="CalendarRange" label="Applied, 7 days" value={sel ? selStats?.sentWeek ?? 0 : week[0].n} tone="sky" href={jobsHref("applied")} />
        <Kpi icon="Send" label="Applied, total" value={sel ? selStats?.sent ?? 0 : sum(SENT)} tone="blue" href={jobsHref("applied")} />
        <Kpi icon="MessageSquareReply" label="Responses" value={sel ? selStats?.responses ?? 0 : sum(["assessment", "interview", "offer", "hired", "rejected"])} tone="violet" href="/inbox" />
        <Kpi icon="Users" label="Interviews" value={sel ? selStats?.interviews ?? 0 : sum(["interview", "offer", "hired"])} tone="emerald" href="/interviews" />
        <Kpi icon="ListTodo" label="To apply" value={sel ? selStats?.toApply ?? 0 : sum(["new", "queued", "ready", "applying", "manual", "needs_info", "failed"])} tone="amber" href={jobsHref("todo")} />
      </div>

      {offer && <FeedOffer offer={offer} />}

      <BySearch searches={allSearches} stats={bySearch} selected={sel?.id ?? null} />

      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Pipeline" icon="Workflow" className="lg:col-span-1">
          <ul className="space-y-1">
            {APP_STATUSES.filter((s) => c[s.value]).map((s) => (
              <li key={s.value}>
                <Link href={`/jobs?status=${s.value}`} className="flex items-center gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-surface-2">
                  <Badge tone={s.tone} icon={s.icon}>{s.label}</Badge><span className="num ml-auto text-muted">{c[s.value]}</span>
                </Link>
              </li>
            ))}
            {!counts.length && <Empty icon="Search" title="Nothing found yet">Searches run automatically through the day.</Empty>}
          </ul>
        </Card>

        <Card title="Needs you" icon="Hand" action={<Link href="/tasks" className="text-xs text-accent">All tasks</Link>}>
          {tasks.length ? (
            <ul className="space-y-2">
              {tasks.map((t) => (
                <li key={t.id} className="flex items-start gap-2 text-sm">
                  <Icon name={t.kind === "answer" ? "CircleHelp" : t.kind === "apply_manually" ? "MousePointerClick" : "ListTodo"} size={15} className="mt-0.5 shrink-0 text-amber-600" />
                  <Link href={t.kind === "answer" ? "/profile#answers" : t.applicationId ? `/applications/${t.applicationId}` : "/tasks"} className="hover:text-accent">{t.title}</Link>
                </li>
              ))}
            </ul>
          ) : <Empty icon="Coffee" title="Nothing for you right now" />}
        </Card>

        <Card title="Recent activity" icon="ScrollText" action={<Link href="/log" className="text-xs text-accent">Log</Link>}>
          <ul className="space-y-2">
            {recent.map((a) => (
              <li key={a.id} className="flex items-start gap-2 text-xs">
                <ActorChip actor={a.actor} />
                <span className="min-w-0 flex-1">{a.applicationId ? <Link className="hover:text-accent" href={`/applications/${a.applicationId}`}>{a.summary}</Link> : a.summary}</span>
                <span className="shrink-0 text-faint">{ago(a.createdAt)}</span>
              </li>
            ))}
            {!recent.length && <Empty icon="ScrollText" title="No activity yet" />}
          </ul>
        </Card>
      </div>
    </>
  );
}


/**
 * Key numbers per search: one bar per search for applications sent (single hue: one measure, so no colour legend),
 * the exact numbers beside it as text, and a hover title on each bar. The table is its own accessible data view.
 */
function BySearch({ searches, stats, selected }: { searches: { id: string; name: string; priority: number; active: boolean }[]; stats: Map<string | null, SearchStats>; selected: string | null }) {
  const rows = searches.map((x) => ({ ...x, k: stats.get(x.id) }));
  const max = Math.max(1, ...rows.map((r) => r.k?.sent ?? 0));
  const cell = (id: string, tab: string, n: number | undefined) => <Link href={`/jobs?tab=${tab}&search=${id}`} className="num hover:text-accent">{n ?? 0}</Link>;
  return (
    <Card title="By search" icon="ChartBar" className="mb-5" pad={false}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="th">Search</th><th className="th w-[34%]">Applied</th>
              <th className="th text-right">7 days</th><th className="th text-right">To apply</th><th className="th text-right">Responses</th><th className="th text-right">Interviews</th><th className="th text-right">Skipped</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const sent = r.k?.sent ?? 0;
              return (
                <tr key={r.id} className={cn("row", selected === r.id && "bg-accent-soft/40")}>
                  <td className="td max-w-[16rem]">
                    <Link href={`/?search=${r.id}`} className={cn("flex items-center gap-2 truncate hover:text-accent", !r.active && "text-faint")}>
                      <span className="num flex h-5 w-5 shrink-0 items-center justify-center rounded bg-surface-2 text-[10px] font-semibold">{r.priority}</span>
                      <span className="truncate">{r.name}</span>{!r.active && <span className="text-xs">(off)</span>}
                    </Link>
                  </td>
                  <td className="td">
                    <Link href={`/jobs?tab=applied&search=${r.id}`} className="group flex items-center gap-2" title={`${r.name}: ${sent} applied`}>
                      <span className="relative h-2.5 flex-1 rounded-r bg-surface-2">
                        <span className="absolute inset-y-0 left-0 rounded-r bg-accent transition group-hover:opacity-80" style={{ width: `${(sent / max) * 100}%` }} />
                      </span>
                      <span className="num w-7 text-right font-medium">{sent}</span>
                    </Link>
                  </td>
                  <td className="td text-right">{cell(r.id, "applied", r.k?.sentWeek)}</td>
                  <td className="td text-right">{cell(r.id, "todo", r.k?.toApply)}</td>
                  <td className="td text-right">{cell(r.id, "applied", r.k?.responses)}</td>
                  <td className="td text-right">{cell(r.id, "applied", r.k?.interviews)}</td>
                  <td className="td text-right text-muted">{cell(r.id, "skipped", r.k?.skipped)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
