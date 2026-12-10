import Link from "next/link";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { Badge, Card, Empty, Icon, PageHeader } from "@/components/ui";
import { dateTime, extUrl } from "@/lib/format";
import { Submit } from "@/components/submit";
import { save } from "./actions";
import { me } from "../_lib";
import { userTz } from "@/lib/services/profile";

const KINDS = [["screen", "Screening call"], ["interview", "Interview"], ["technical", "Technical"], ["assessment", "Assessment"], ["final", "Final"]];
const STATUS = [["to_schedule", "To schedule"], ["scheduled", "Scheduled"], ["done", "Done"], ["cancelled", "Cancelled"]];
import { nowMs, toLocalInput as local } from "@/lib/time";

type Row = { i: typeof schema.interviews.$inferSelect; title: string | null; company: string | null };

function List({ items, empty, tz }: { items: Row[]; empty: string; tz: string }) {
  return items.length ? (
    <ul className="divide-y divide-line">
      {items.map(({ i, title, company }) => (
        <li key={i.id} className="flex flex-wrap items-start gap-3 py-3">
          <div className="w-36 shrink-0 text-sm font-medium">{i.startAt ? dateTime(i.startAt, tz) : <span className="text-amber-600">To schedule</span>}</div>
          <div className="min-w-0 flex-1">
            <Link href={`/interviews?edit=${i.id}`} className="font-medium hover:text-accent">{i.title}</Link>
            <div className="text-xs text-muted">{company ? <Link href={`/applications/${i.applicationId}`} className="hover:text-accent">{title} · {company}</Link> : null}{i.withWhom ? ` · with ${i.withWhom}` : ""}</div>
            {i.prep && <details className="mt-1"><summary className="cursor-pointer text-xs text-muted">Prep notes</summary><p className="mt-1 whitespace-pre-wrap text-xs">{i.prep}</p></details>}
          </div>
          <div className="flex items-center gap-2">
            <Badge tone="slate">{KINDS.find(([k]) => k === i.kind)?.[1] ?? i.kind}</Badge>
            {i.joinUrl && <a href={extUrl(i.joinUrl)} target="_blank" rel="noreferrer" className="btn btn-sm"><Icon name="Video" size={13} />Join</a>}
          </div>
        </li>
      ))}
    </ul>
  ) : <Empty icon="CalendarDays" title={empty} />;
}

export default async function Interviews({ searchParams }: { searchParams: Promise<{ edit?: string; new?: string; application?: string }> }) {
  const { uid } = await me();
  const sp = await searchParams;
  const [rows, apps] = await Promise.all([
    db.select({ i: schema.interviews, title: schema.jobs.title, company: schema.jobs.companyName }).from(schema.interviews)
      .leftJoin(schema.applications, eq(schema.applications.id, schema.interviews.applicationId)).leftJoin(schema.jobs, eq(schema.jobs.id, schema.applications.jobId))
      .where(eq(schema.interviews.userId, uid)).orderBy(schema.interviews.startAt),
    db.select({ id: schema.applications.id, title: schema.jobs.title, company: schema.jobs.companyName }).from(schema.applications).innerJoin(schema.jobs, eq(schema.jobs.id, schema.applications.jobId))
      .where(and(eq(schema.applications.userId, uid), inArray(schema.applications.status, ["applied", "acknowledged", "assessment", "interview", "offer"]))).orderBy(schema.jobs.companyName),
  ]);
  const now = nowMs();
  const tz = await userTz(uid);
  const toSchedule = rows.filter((r) => r.i.status === "to_schedule");
  const upcoming = rows.filter((r) => r.i.status === "scheduled" && r.i.startAt && r.i.startAt.getTime() >= now - 3600_000);
  const past = rows.filter((r) => !toSchedule.includes(r) && !upcoming.includes(r)).reverse();
  const editing = sp.edit ? rows.find((r) => r.i.id === sp.edit)?.i : null;
  const showForm = !!editing || !!sp.new;
  const v = editing ?? { id: "", title: "", kind: "interview", applicationId: sp.application ?? null, startAt: null, endAt: null, location: "", joinUrl: "", withWhom: "", prep: "", notes: "", status: "scheduled" };

  return (
    <>
      <PageHeader icon="CalendarDays" title="Interviews" count={upcoming.length}>
        <Link href="/interviews?new=1" className="btn btn-primary"><Icon name="Plus" size={14} />Add</Link>
      </PageHeader>
      {showForm && (
        <Card title={editing ? "Edit interview" : "New interview"} icon="CalendarPlus" className="mb-5">
          <form action={save} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {editing && <input type="hidden" name="id" value={editing.id} />}
            <label className="block sm:col-span-2"><span className="label">Title</span><input name="title" defaultValue={v.title} required className="input" placeholder="e.g. First interview, Acme" /></label>
            <label className="block"><span className="label">Type</span><select name="kind" defaultValue={v.kind} className="input">{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label className="block"><span className="label">Status</span><select name="status" defaultValue={v.status} className="input">{STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label className="block sm:col-span-2"><span className="label">Application</span>
              <select name="applicationId" defaultValue={v.applicationId ?? ""} className="input"><option value="">—</option>{apps.map((a) => <option key={a.id} value={a.id}>{a.company} · {a.title}</option>)}</select></label>
            <label className="block"><span className="label">When (your time)</span><input type="datetime-local" name="startAt" defaultValue={local(v.startAt, tz)} className="input" /></label>
            <label className="block"><span className="label">Length (min)</span><input type="number" name="duration" min={5} defaultValue={v.startAt && v.endAt ? Math.round((v.endAt.getTime() - v.startAt.getTime()) / 60000) : 45} className="input" /></label>
            <label className="block"><span className="label">With</span><input name="withWhom" defaultValue={v.withWhom ?? ""} className="input" /></label>
            <label className="block"><span className="label">Location</span><input name="location" defaultValue={v.location ?? ""} className="input" /></label>
            <label className="block sm:col-span-2"><span className="label">Video link</span><input name="joinUrl" type="url" defaultValue={v.joinUrl ?? ""} className="input" /></label>
            <label className="block sm:col-span-2"><span className="label">Prep notes</span><textarea name="prep" defaultValue={v.prep ?? ""} className="input" /></label>
            <label className="block sm:col-span-2"><span className="label">Notes after</span><textarea name="notes" defaultValue={v.notes ?? ""} className="input" /></label>
            <div className="flex gap-2 sm:col-span-2 lg:col-span-4"><Submit className="btn-primary" icon="Save">Save</Submit><Link href="/interviews" className="btn btn-ghost">Cancel</Link></div>
          </form>
        </Card>
      )}
      <div className="space-y-5">
        {toSchedule.length > 0 && <Card title="To schedule" icon="CalendarClock"><List items={toSchedule} empty="" tz={tz} /></Card>}
        <Card title="Upcoming" icon="CalendarDays"><List items={upcoming} empty="No interviews booked yet" tz={tz} /></Card>
        {past.length > 0 && <Card title="Past" icon="History"><List items={past} empty="" tz={tz} /></Card>}
      </div>
    </>
  );
}
