import Link from "next/link";
import { and, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import { APP_STATUSES, WORKPLACES, byValue } from "@/lib/constants";
import { Badge, Card, Empty, Icon, Meter, PageHeader, Status, cn } from "@/components/ui";
import { ago } from "@/lib/format";
import { Submit } from "@/components/submit";
import { AutoSelect } from "@/components/auto-select";
import { salary } from "@/components/job-bits";
import { addJob, applyAnyway, skip } from "../applications/actions";
import { me } from "../_lib";

const TABS: { key: string; label: string; statuses: string[] | null; hidden?: boolean }[] = [
  { key: "check", label: "To check", statuses: ["new"] },
  { key: "fit", label: "Good fit", statuses: ["queued", "ready", "applying"] },
  { key: "manual", label: "Apply yourself", statuses: ["manual"] },
  { key: "info", label: "Needs an answer", statuses: ["needs_info"] },
  { key: "failed", label: "Couldn't apply", statuses: ["failed"] },
  // Everything already sent, wherever it is in the process.
  { key: "applied", label: "Applied", statuses: ["applied", "acknowledged", "assessment", "interview", "offer", "hired", "rejected", "withdrawn"] },
  { key: "skipped", label: "Skipped", statuses: ["skipped", "closed"] },
  { key: "all", label: "All", statuses: null },
  // Not a pill: the "to apply" number on Searches / Overview links here (every job still to send, whatever the step).
  { key: "todo", label: "To apply", statuses: ["new", "queued", "ready", "applying", "manual", "needs_info", "failed"], hidden: true },
];

// Sortable columns: click a header to sort, click again to flip. Sorted in SQL so it covers every row, not just the 300 shown.
const SORTS: Record<string, { label: string; by: SQL[]; firstDir: "asc" | "desc" }> = {
  fit: { label: "Fit", by: [sql`${schema.applications.score}`], firstDir: "desc" },
  job: { label: "Job", by: [sql`lower(${schema.jobs.title})`], firstDir: "asc" },
  company: { label: "Company", by: [sql`lower(${schema.jobs.companyName})`], firstDir: "asc" },
  where: { label: "Where", by: [sql`array_position(array['remote','hybrid','on_site']::text[], ${schema.jobs.workplace})`, sql`${schema.applications.commuteMin}`], firstDir: "asc" },
  salary: { label: "Salary", by: [sql`coalesce(${schema.jobs.salaryMax}, ${schema.jobs.salaryMin})`], firstDir: "desc" },
  posted: { label: "Posted", by: [sql`coalesce(${schema.jobs.postedAt}, ${schema.jobs.firstSeenAt})`], firstDir: "desc" },
  applied: { label: "Applied", by: [sql`${schema.applications.appliedAt}`], firstDir: "desc" },
  status: { label: "Status", by: [sql`${schema.applications.status}`], firstDir: "asc" },
};

export default async function Jobs({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { uid } = await me();
  const sp = await searchParams;
  // No tab chosen: open on good fits, or on the jobs still to check when there are none yet.
  const firstTab = sp.tab ?? ((await db.select({ n: sql<number>`count(*)::int` }).from(schema.applications)
    .where(and(eq(schema.applications.userId, uid), inArray(schema.applications.status, ["queued", "ready", "applying"]))))[0].n ? "fit" : "check");
  const tab = sp.status ? null : TABS.find((t) => t.key === firstTab) ?? TABS[1];
  const sort = sp.sort && SORTS[sp.sort] ? sp.sort : null;
  const dir = sort ? (sp.dir === "asc" || sp.dir === "desc" ? sp.dir : SORTS[sort].firstDir) : null;
  const conds: SQL[] = [eq(schema.applications.userId, uid)];
  if (sp.status) conds.push(eq(schema.applications.status, sp.status));
  else if (tab?.statuses) conds.push(inArray(schema.applications.status, tab.statuses));
  if (sp.search) conds.push(eq(schema.applications.searchId, sp.search));
  if (sp.q) conds.push(sql`(${schema.jobs.title} ilike ${`%${sp.q}%`} or ${schema.jobs.companyName} ilike ${`%${sp.q}%`})`);

  const [rows, searches, counts] = await Promise.all([
    db.select({ a: schema.applications, j: schema.jobs, search: schema.searches.name }).from(schema.applications)
      .innerJoin(schema.jobs, eq(schema.jobs.id, schema.applications.jobId))
      .leftJoin(schema.searches, eq(schema.searches.id, schema.applications.searchId))
      .where(and(...conds)).orderBy(...(sort
        ? [...SORTS[sort].by.map((e) => dir === "asc" ? sql`${e} asc nulls last` : sql`${e} desc nulls last`), desc(schema.applications.createdAt)]
        : tab?.key === "applied"
        ? [sql`${schema.applications.appliedAt} desc nulls last`] // newest sends first
        : [sql`${schema.applications.score} desc nulls last`, desc(schema.jobs.postedAt)])).limit(300),
    db.select({ id: schema.searches.id, name: schema.searches.name }).from(schema.searches).where(eq(schema.searches.userId, uid)).orderBy(schema.searches.priority),
    // Pill counts follow the search filter, so each pill shows what that search has in it.
    db.select({ status: schema.applications.status, n: sql<number>`count(*)::int` }).from(schema.applications)
      .where(and(eq(schema.applications.userId, uid), sp.search ? eq(schema.applications.searchId, sp.search) : undefined)).groupBy(schema.applications.status),
  ]);
  const c = Object.fromEntries(counts.map((r) => [r.status, r.n])) as Record<string, number>;
  const href = (p: Record<string, string | undefined>) => `/jobs?${new URLSearchParams(Object.entries({ tab: tab?.key, search: sp.search, q: sp.q, sort: sort ?? undefined, dir: dir ?? undefined, ...p }).filter(([, v]) => v) as [string, string][])}`;

  // Header link: first click sorts in the natural direction for that column (best fit / highest pay / newest first), the next click flips it.
  const sortLink = (key: string) => {
    const on = sort === key;
    const next = on ? (dir === "asc" ? "desc" : "asc") : SORTS[key].firstDir;
    return (
      <Link href={href({ sort: key, dir: next })} title={`Sort by ${SORTS[key].label.toLowerCase()}`}
        className={cn("inline-flex items-center gap-0.5 hover:text-ink", on && "text-ink")}>
        {SORTS[key].label}{on && <Icon name={dir === "asc" ? "ArrowUp" : "ArrowDown"} size={11} />}
      </Link>
    );
  };

  return (
    <>
      <PageHeader icon="BriefcaseBusiness" title="Jobs" count={rows.length}>
        <form className="flex w-full flex-wrap gap-2 sm:w-auto" action="/jobs">
          <input type="hidden" name="tab" value={tab?.key ?? "all"} />
          {sort && <><input type="hidden" name="sort" value={sort} /><input type="hidden" name="dir" value={dir ?? ""} /></>}
          <input name="q" defaultValue={sp.q} placeholder="Title or company" className="input min-w-0 flex-1 py-1.5 sm:w-48 sm:flex-none" aria-label="Search jobs" />
          <AutoSelect key={sp.search ?? ""} name="search" defaultValue={sp.search ?? ""} className="input min-w-0 flex-1 py-1.5 sm:w-48 sm:flex-none" aria-label="Search">
            <option value="">All searches</option>
            {searches.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </AutoSelect>
          <button className="btn"><Icon name="Filter" size={14} />Filter</button>
        </form>
      </PageHeader>

      <nav className="mb-4 flex flex-wrap gap-1" aria-label="Job status">
        {TABS.filter((t) => !t.hidden || tab?.key === t.key).map((t) => {
          const n = t.statuses ? t.statuses.reduce((a, s) => a + (c[s] ?? 0), 0) : Object.values(c).reduce((a, b) => a + b, 0);
          return (
            <Link key={t.key} href={href({ tab: t.key })} aria-current={tab?.key === t.key ? "page" : undefined}
              className={cn("rounded-lg px-2.5 py-1 text-xs font-medium transition", tab?.key === t.key ? "bg-accent text-on-accent" : "border border-line bg-surface text-muted hover:text-ink")}>
              {t.label} <span className="num opacity-75">{n}</span>
            </Link>
          );
        })}
        {sp.status && <Badge tone="indigo">{byValue(APP_STATUSES, sp.status).label} <Link href="/jobs" aria-label="Clear status filter"><Icon name="X" size={11} /></Link></Badge>}
      </nav>

      <Card pad={false}>
        {rows.length ? (
          <div className="relative overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr>
                <th className="th">{sortLink("fit")}</th>
                <th className="th">{sortLink("job")} <span className="text-faint">·</span> {sortLink("company")}</th>
                <th className="th">{sortLink("where")}</th>
                <th className="th">{sortLink("salary")}</th>
                <th className="th">{sortLink("posted")} <span className="text-faint">·</span> {sortLink("applied")}</th>
                <th className="th">{sortLink("status")}</th><th className="th"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {rows.map(({ a, j, search }) => {
                  const w = byValue(WORKPLACES, j.workplace);
                  return (
                    <tr key={a.id} className="row">
                      <td className="td">{a.score != null ? <Meter value={a.score} /> : <span className="text-xs text-faint">—</span>}</td>
                      <td className="td max-w-[22rem]">
                        <Link href={`/applications/${a.id}`} className="block truncate font-medium hover:text-accent">{j.title}</Link>
                        <div className="truncate text-xs text-muted">{j.companyName}{search ? <span className="text-faint"> · {search}</span> : null}</div>
                      </td>
                      <td className="td whitespace-nowrap text-xs">
                        <Badge tone={w.tone} icon={w.icon}>{w.label}</Badge>
                        <div className="mt-0.5 max-w-[12rem] truncate text-muted">{j.location ?? ""}{a.commuteMin ? ` · ${a.commuteMin} min` : ""}</div>
                      </td>
                      <td className="td whitespace-nowrap text-xs text-muted">{salary(j) ?? "—"}</td>
                      <td className="td whitespace-nowrap text-xs text-muted">{ago(j.postedAt ?? j.firstSeenAt)}{a.appliedAt && <div className="text-faint">applied {ago(a.appliedAt)}</div>}</td>
                      <td className="td max-w-[18rem]">
                        <Status opts={APP_STATUSES} value={a.status} />
                        {a.statusReason && <div className="mt-0.5 line-clamp-2 text-xs text-muted" title={a.statusReason}>{a.statusReason}</div>}
                      </td>
                      <td className="td">
                        <div className="flex justify-end gap-1">
                          {["skipped", "closed"].includes(a.status) ? (
                            <form action={applyAnyway}><input type="hidden" name="id" value={a.id} /><Submit className="btn-sm" icon="Send">Apply anyway</Submit></form>
                          ) : ["new", "queued", "ready", "manual", "needs_info", "failed"].includes(a.status) ? (
                            <form action={skip}><input type="hidden" name="id" value={a.id} /><Submit className="btn-sm btn-ghost" icon="SkipForward">Skip</Submit></form>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <Empty icon="Search" title="No jobs here">New jobs come in each time your searches run (Run now on a search, or your agent&apos;s next session). You can also add a job by hand below.</Empty>}
      </Card>

      <details className="card mt-5 p-4">
        <summary className="cursor-pointer text-sm font-medium"><Icon name="Plus" size={14} className="mr-1 inline" />Add a job by hand</summary>
        <form action={addJob} className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block sm:col-span-2"><span className="label">Link to the job (company careers page if you can)</span><input name="url" type="url" required className="input" /></label>
          <label className="block"><span className="label">Title</span><input name="title" required className="input" /></label>
          <label className="block"><span className="label">Company</span><input name="company" required className="input" /></label>
          <label className="block"><span className="label">Location</span><input name="location" className="input" /></label>
          <label className="block"><span className="label">Workplace</span><select name="workplace" className="input"><option value="">—</option>{WORKPLACES.map((w) => <option key={w.value} value={w.value}>{w.label}</option>)}</select></label>
          <label className="block sm:col-span-2"><span className="label">Description (paste it: helps the fit check and the CV)</span><textarea name="description" className="input min-h-28" /></label>
          <div className="sm:col-span-2"><Submit className="btn-primary" icon="Plus">Add and check it</Submit></div>
        </form>
      </details>
    </>
  );
}
