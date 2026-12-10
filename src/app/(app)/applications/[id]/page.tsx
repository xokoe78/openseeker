import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { APP_STATUSES, EMAIL_KINDS, WORKPLACES, byValue } from "@/lib/constants";
import { ActorChip, Badge, Card, Empty, Icon, Meter, PageHeader, Status } from "@/components/ui";
import { ago, dateTime, day, extUrl } from "@/lib/format";
import { Submit } from "@/components/submit";
import { ActionButton } from "@/components/action-button";
import { PLATFORM_LABEL, salary } from "@/components/job-bits";
import { isAutomatable } from "@/lib/sources/platform";
import { applyAnyway, changeStatus, markApplied, rebuild, saveNote, sendNow, skip, testFill } from "../actions";
import { me } from "../../_lib";
import { userTz } from "@/lib/services/profile";

const Hidden = ({ id }: { id: string }) => <input type="hidden" name="id" value={id} />;

export default async function ApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  const { uid } = await me();
  const tz = await userTz(uid);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [row] = await db.select({ a: schema.applications, j: schema.jobs, search: schema.searches.name, co: schema.companies }).from(schema.applications)
    .innerJoin(schema.jobs, eq(schema.jobs.id, schema.applications.jobId))
    .leftJoin(schema.searches, eq(schema.searches.id, schema.applications.searchId))
    .leftJoin(schema.companies, eq(schema.companies.id, schema.jobs.companyId))
    .where(and(eq(schema.applications.id, id), eq(schema.applications.userId, uid)));
  if (!row) notFound();
  const { a, j, co } = row;
  const [docs, emails, interviews, timeline] = await Promise.all([
    db.select({ id: schema.documents.id, kind: schema.documents.kind, filename: schema.documents.filename, createdAt: schema.documents.createdAt }).from(schema.documents).where(and(eq(schema.documents.applicationId, id), eq(schema.documents.userId, uid))).orderBy(schema.documents.createdAt),
    db.select().from(schema.emails).where(and(eq(schema.emails.applicationId, id), eq(schema.emails.userId, uid))).orderBy(desc(schema.emails.receivedAt)),
    db.select().from(schema.interviews).where(and(eq(schema.interviews.applicationId, id), eq(schema.interviews.userId, uid))).orderBy(schema.interviews.startAt),
    db.select().from(schema.activities).where(and(eq(schema.activities.applicationId, id), eq(schema.activities.userId, uid))).orderBy(desc(schema.activities.createdAt)).limit(40),
  ]);
  const resume = docs.find((d) => d.kind === "resume"), letter = docs.find((d) => d.kind === "cover_letter");
  const shots = docs.filter((d) => d.kind === "screenshot");
  const w = byValue(WORKPLACES, j.workplace);
  const applyUrl = j.applyUrl ?? j.url;
  const pending = ["new", "queued", "ready", "manual", "needs_info", "failed"].includes(a.status);

  return (
    <>
      <PageHeader icon="BriefcaseBusiness" title={j.title}>
        <Status opts={APP_STATUSES} value={a.status} />
      </PageHeader>

      <div className="-mt-3 mb-5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
        <span className="font-medium text-ink">{j.companyName}</span>
        {co?.isAgency && <Badge tone="amber">Agency</Badge>}
        <Badge tone={w.tone} icon={w.icon}>{w.label}</Badge>
        {j.location && <span><Icon name="MapPin" size={13} className="mr-0.5 inline" />{j.location}{a.commuteMin ? ` · ${a.commuteMin} min commute` : ""}</span>}
        {salary(j) && <span><Icon name="Banknote" size={13} className="mr-0.5 inline" />{salary(j)}</span>}
        <span>posted {ago(j.postedAt ?? j.firstSeenAt)}</span>
        {row.search && <span className="text-faint">· {row.search}</span>}
        <span className="ml-auto flex gap-2">
          {j.url && <a href={extUrl(j.url)} target="_blank" rel="noreferrer" className="btn btn-sm"><Icon name="ExternalLink" size={13} />Posting</a>}
          {j.applyUrl && j.applyUrl !== j.url && <a href={extUrl(j.applyUrl)} target="_blank" rel="noreferrer" className="btn btn-sm"><Icon name="MousePointerClick" size={13} />Apply page</a>}
          {j.platform && <Badge tone={isAutomatable(j.platform) ? "green" : "amber"} title={isAutomatable(j.platform) ? "We can fill this form" : "Can't be automated: you apply, we prepare"}>{PLATFORM_LABEL[j.platform] ?? j.platform}</Badge>}
        </span>
      </div>

      {a.statusReason && (
        <p className="mb-5 flex items-start gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm"><Icon name="Info" size={15} className="mt-0.5 shrink-0 text-faint" />{a.statusReason}</p>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card title="Fit" icon="Target" action={a.score != null ? <Meter value={a.score} /> : null}>
            {a.fit ? (
              <div className="space-y-3 text-sm">
                <p>{a.fit.summary}</p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div><h3 className="label">Matches</h3><ul className="space-y-1">{a.fit.matched.map((m, i) => <li key={i} className="flex gap-1.5"><Icon name="Check" size={14} className="mt-0.5 shrink-0 text-green-600" />{m}</li>)}</ul></div>
                  <div><h3 className="label">Missing</h3><ul className="space-y-1">{a.fit.missing.map((m, i) => <li key={i} className="flex gap-1.5"><Icon name="Minus" size={14} className="mt-0.5 shrink-0 text-faint" />{m}</li>)}{!a.fit.missing.length && <li className="text-faint">Nothing major</li>}</ul></div>
                </div>
                {a.fit.redFlags.length > 0 && <div><h3 className="label">To check</h3><ul className="space-y-1">{a.fit.redFlags.map((m, i) => <li key={i} className="flex gap-1.5 text-amber-700 dark:text-amber-300"><Icon name="TriangleAlert" size={14} className="mt-0.5 shrink-0" />{m}</li>)}</ul></div>}
              </div>
            ) : <Empty icon="Target" title="Not checked yet">The fit check runs automatically.</Empty>}
          </Card>

          <Card title="Apply" icon="Send">
            <div className="flex flex-wrap items-start gap-2">
              {["queued", "ready", "failed", "needs_info", "new"].includes(a.status) && <form action={sendNow}><Hidden id={id} /><Submit className="btn-primary" icon="Send">Send now</Submit></form>}
              {pending && applyUrl && isAutomatable(j.platform) && <ActionButton action={testFill} fields={{ id }} label="Test fill (no submit)" icon="FlaskConical" pendingText="Filling the form… (1-3 min)" hint="Opens the form, fills it and takes screenshots, without submitting" />}
              {["skipped", "closed"].includes(a.status) && <form action={applyAnyway}><Hidden id={id} /><Submit icon="Send">Apply anyway</Submit></form>}
              {pending && <form action={markApplied}><Hidden id={id} /><Submit icon="CircleCheck">I applied myself</Submit></form>}
              {pending && <form action={skip}><Hidden id={id} /><Submit className="btn-ghost" icon="SkipForward">Skip</Submit></form>}
              {a.appliedAt && !["withdrawn", "rejected", "hired"].includes(a.status) && <form action={changeStatus}><Hidden id={id} /><input type="hidden" name="status" value="withdrawn" /><Submit className="btn-ghost" icon="Undo2">Withdraw</Submit></form>}
              <form action={changeStatus} className="ml-auto flex gap-1.5">
                <Hidden id={id} />
                <select name="status" defaultValue={a.status} className="input w-40 py-1" aria-label="Change status">{APP_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select>
                <Submit className="btn-sm" icon="Check">Set</Submit>
              </form>
            </div>
            {a.status === "manual" && applyUrl && (
              <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                This one can&apos;t be sent automatically. Your tailored CV{letter ? " and cover letter are" : " is"} ready below: <a href={extUrl(applyUrl)} target="_blank" rel="noreferrer" className="font-medium underline">open the application page</a>, then click &quot;I applied myself&quot;.
              </p>
            )}
            <dl className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
              <div><dt className="text-faint">Sent</dt><dd>{a.appliedAt ? dateTime(a.appliedAt, tz) : "—"}</dd></div>
              <div><dt className="text-faint">How</dt><dd>{a.method ?? "—"}</dd></div>
              <div><dt className="text-faint">Attempts</dt><dd className="num">{a.attempts}</dd></div>
              <div><dt className="text-faint">Next step</dt><dd>{a.nextStep ?? "—"}</dd></div>
            </dl>
            {a.applyLog.length > 0 && (
              <details className="mt-4"><summary className="cursor-pointer text-xs font-medium text-muted">What happened ({a.applyLog.length} steps)</summary>
                <ol className="mt-2 space-y-1 border-l border-line pl-3 text-xs">
                  {a.applyLog.map((l, i) => <li key={i}><span className="text-faint">{new Date(l.at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</span> <span className="font-medium">{l.step}</span>{l.detail ? <span className="text-muted">: {l.detail}</span> : null}</li>)}
                </ol>
              </details>
            )}
            {a.formAnswers.length > 0 && (
              <details className="mt-3"><summary className="cursor-pointer text-xs font-medium text-muted">Answers given on the form ({a.formAnswers.length})</summary>
                <dl className="mt-2 space-y-1.5 text-xs">{a.formAnswers.map((x, i) => <div key={i}><dt className="text-muted">{x.q}</dt><dd className="font-medium">{x.a}</dd></div>)}</dl>
              </details>
            )}
            {shots.length > 0 && (
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                {shots.map((s) => (
                  <a key={s.id} href={`/api/documents/${s.id}`} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-line" title={s.filename}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/documents/${s.id}`} alt={s.filename} className="max-h-64 w-full object-cover object-top" loading="lazy" />
                    <span className="block px-2 py-1 text-[11px] text-muted">{s.filename}</span>
                  </a>
                ))}
              </div>
            )}
          </Card>

          <Card title="Job description" icon="FileText">
            <details>
              <summary className="cursor-pointer text-xs text-muted">Show the full description</summary>
              <div className="mt-3 whitespace-pre-wrap text-sm leading-relaxed">{j.description ?? "No description."}</div>
            </details>
          </Card>
        </div>

        <div className="space-y-5">
          <Card title="Materials" icon="FileCheck">
            <ul className="space-y-2 text-sm">
              <li className="flex items-center gap-2"><Icon name="FileUser" size={15} className="text-faint" />{resume ? <><a href={`/api/documents/${resume.id}`} target="_blank" rel="noreferrer" className="hover:text-accent">Tailored CV</a><a href={`/api/documents/${resume.id}?download=1`} className="ml-auto text-xs text-muted hover:text-accent">Download</a></> : <span className="text-faint">CV not built yet</span>}</li>
              <li className="flex items-center gap-2"><Icon name="Mail" size={15} className="text-faint" />{letter ? <><a href={`/api/documents/${letter.id}`} target="_blank" rel="noreferrer" className="hover:text-accent">Cover letter</a><a href={`/api/documents/${letter.id}?download=1`} className="ml-auto text-xs text-muted hover:text-accent">Download</a></> : <span className="text-faint">No cover letter</span>}</li>
            </ul>
            {a.coverLetter && <details className="mt-3"><summary className="cursor-pointer text-xs text-muted">Letter text</summary><p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed">{a.coverLetter}</p></details>}
            <div className="mt-3"><ActionButton action={rebuild} fields={{ id }} label="Rebuild materials" icon="RefreshCw" pendingText="Tailoring…" className="btn-sm" /></div>
          </Card>

          <Card title="Emails" icon="Inbox">
            {emails.length ? (
              <ul className="space-y-2 text-sm">
                {emails.map((e) => { const k = byValue(EMAIL_KINDS, e.kind); return (
                  <li key={e.id}><div className="flex items-center gap-1.5"><Badge tone={k.tone} icon={k.icon}>{k.label}</Badge><span className="ml-auto text-xs text-faint">{ago(e.receivedAt)}</span></div>
                    <div className="mt-0.5 font-medium">{e.subject}</div><div className="text-xs text-muted">{e.summary ?? e.snippet}</div></li>
                ); })}
              </ul>
            ) : <p className="text-xs text-faint">No emails linked yet.</p>}
          </Card>

          <Card title="Interviews" icon="CalendarDays" action={<Link href={`/interviews?new=1&application=${id}`} className="text-xs text-accent">Add</Link>}>
            {interviews.length ? (
              <ul className="space-y-2 text-sm">{interviews.map((i) => <li key={i.id}><Link href={`/interviews?edit=${i.id}`} className="font-medium hover:text-accent">{i.title}</Link><div className="text-xs text-muted">{i.startAt ? dateTime(i.startAt, tz) : "to schedule"}{i.withWhom ? ` · ${i.withWhom}` : ""}</div></li>)}</ul>
            ) : <p className="text-xs text-faint">None yet.</p>}
          </Card>

          <Card title="Notes" icon="NotebookPen">
            {a.notes && <p className="mb-3 whitespace-pre-wrap text-xs leading-relaxed">{a.notes}</p>}
            <form action={saveNote} className="space-y-2"><Hidden id={id} /><textarea name="note" className="input min-h-16" placeholder="Add a note" /><Submit className="btn-sm" icon="Plus">Add note</Submit></form>
          </Card>

          <Card title="History" icon="History">
            <ul className="space-y-2 text-xs">
              {timeline.map((t) => <li key={t.id} className="flex items-start gap-2"><ActorChip actor={t.actor} /><span className="min-w-0 flex-1">{t.summary}{t.why && <span className="block text-faint">{t.why}</span>}</span><span className="shrink-0 text-faint">{day(t.createdAt)}</span></li>)}
              {!timeline.length && <li className="text-faint">Nothing yet.</li>}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
