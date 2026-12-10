/**
 * Job emails. The agent reads the user's mailbox with its own email tool (only if the user allowed it) and hands each
 * job email in with `do ingestEmail`, ideally with its own reading (kind, summary, matching application). Without a
 * reading, the app sorts it itself when ANTHROPIC_API_KEY is set, else stores it as "other" for the agent to classify.
 * Effects:
 *  - application status moves FORWARD only (applied < acknowledged < assessment < interview < offer); a rejection
 *    closes any application not yet at offer;
 *  - interview invites → an interview row and a task;
 *  - questions / replies needed / offers / recruiters → tasks for the user;
 *  - mailbox housekeeping is returned to the agent (label + archive or not) for it to apply in the mailbox.
 */
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db/client";
import { MODEL_FAST, aiEnabled, structured } from "@/lib/ai";
import { log, type Actor } from "./log";
import { getSettings, userTz } from "./profile";
import { ensureTask, saveInterview, setStatus } from "./records";

export type EmailInput = { messageId: string; threadId?: string | null; from: string; fromName?: string | null; subject?: string | null; body: string; receivedAt?: Date | string | null; snippet?: string | null };
export type EmailKind = "acknowledgement" | "rejection" | "interview" | "assessment" | "offer" | "info_request" | "recruiter" | "job_alert" | "other";

/* ---------- Cheap pre-filter (no AI) ---------- */

const JOB_SENDERS = /(greenhouse\.io|greenhouse-mail\.io|lever\.co|ashbyhq\.com|workable\.com|workablemail\.com|smartrecruiters\.com|myworkday\.com|workday\.com|teamtailor\.com|teamtailor-mail\.com|recruitee\.com|bamboohr\.com|personio\.|pinpointhq\.com|icims\.com|successfactors|taleo\.net|jobvite\.com|breezy\.hr|hirehive|applytojob\.com|jazzhr|linkedin\.com|indeed\.com|indeedemail\.com|reed\.co\.uk|totaljobs\.com|cv-library\.co\.uk|cvlibrary|glassdoor|otta\.com|welcometothejungle|hiringthing|rippling|gem\.com|dover\.com|join\.com|jobs\.ac\.uk|guardianjobs|adzuna|technojobs|cwjobs|jobserve)/i;
const LINKEDIN_NON_JOB = /linkedin\.com/i;
const LINKEDIN_JOB_LOCAL = /^(jobs-noreply|jobalerts-noreply|jobs-listings|hiring-|inmail-hit-reply|messages-noreply)/i;
const JOB_SUBJECT = /application|applying|applied|interview|candidate|your cv|\bcv\b|résumé|resume|\brole\b|position|vacancy|opportunity|assessment|offer|recruit|hiring|talent|shortlist|next steps|thank you for your interest/i;

const domainOf = (email: string) => email.split("@")[1]?.toLowerCase() ?? "";
const squash = (s: string) => s.toLowerCase().replace(/\b(ltd|limited|plc|llp|inc|group|uk|the|careers|jobs|recruitment|talent|team|hiring)\b|[^a-z0-9]/g, "");

/** A company the user applied to (used to spot replies from it). */
export type KnownCompany = { name: string; domain: string | null };

export function looksJobRelated(e: { from: string; fromName?: string | null; subject?: string | null }, companies: KnownCompany[] = []) {
  const from = e.from.toLowerCase();
  const dom = domainOf(from);
  if (LINKEDIN_NON_JOB.test(dom)) return LINKEDIN_JOB_LOCAL.test(from.split("@")[0]) || JOB_SUBJECT.test(e.subject ?? "");
  if (JOB_SENDERS.test(dom)) return true;
  const name = squash(e.fromName ?? "");
  for (const c of companies) {
    if (c.domain && (dom === c.domain || dom.endsWith(`.${c.domain}`))) return true;
    const n = squash(c.name);
    if (n.length >= 3 && (squash(dom.split(".")[0]) === n || (name && name.includes(n)))) return true;
  }
  return JOB_SUBJECT.test(e.subject ?? "");
}

/* ---------- AI reading ---------- */

const Reading = z.object({
  isJobRelated: z.boolean().describe("true only if this email is about the person's job search: an application, interview, recruiter, job offer, assessment, or a job alert"),
  kind: z.enum(["acknowledgement", "rejection", "interview", "assessment", "offer", "info_request", "recruiter", "job_alert", "other"]),
  company: z.string().nullable().describe("The hiring company (not the ATS vendor, not the recruitment agency unless the agency is the only name)"),
  role: z.string().nullable(),
  summary: z.string().describe("One short plain line: what this email says"),
  needsReply: z.boolean().describe("The person must answer or act (book a slot, answer a question, send documents, accept/decline)"),
  nextStep: z.string().nullable().describe("What the person should do next, or what happens next, in a few words. null if nothing"),
  applicationId: z.string().nullable().describe("The id of the matching application from the list, or null if none clearly matches"),
  interview: z.object({
    startAt: z.string().nullable().describe("ISO 8601 date-time WITH offset (the person's timezone) if a specific time is confirmed, else null"),
    endAt: z.string().nullable(),
    format: z.string().nullable().describe("e.g. phone screen, video call, on-site, technical interview"),
    location: z.string().nullable(), joinUrl: z.string().nullable(), schedulingLink: z.string().nullable(),
    proposedTimes: z.array(z.string()).describe("Times offered for the person to choose from, as written"),
    withWhom: z.string().nullable(),
  }).nullable().describe("Only for interview / assessment emails"),
});
export type EmailReading = z.infer<typeof Reading>;

const SYSTEM = `You sort one email from a job seeker's inbox. Decide whether it concerns their job search and what kind it is:
- acknowledgement: the company/ATS confirms it received an application.
- rejection: they are not moving forward (incl. "position filled", "decided to pursue other candidates").
- interview: invitation to or confirmation of any interview / screening call / meeting about a role, or a request to book one.
- assessment: a test, take-home task, online assessment or questionnaire to complete.
- offer: a job offer or verbal offer follow-up.
- info_request: the company asks for information or documents (right to work, references, salary, availability…) without inviting to interview.
- recruiter: a recruiter or agency approaching the person about a role (not about an application they made).
- job_alert: automated list of job suggestions (LinkedIn/Indeed alerts…).
- other: job-related but none of the above. If it is not about their job search at all (newsletters, receipts, personal mail), set isJobRelated false and kind other.
Match it to one of their applications only when the company (and ideally the role) clearly fits; an ATS email names the hiring company in the body or sender name. Dates: resolve relative dates ("next Tuesday at 2pm") against the email's received date, in the person's timezone (given with the email). Never invent details that are not in the email.`;

async function recentApplications(userId: string) {
  return db.select({ id: schema.applications.id, status: schema.applications.status, appliedAt: schema.applications.appliedAt, company: schema.jobs.companyName, title: schema.jobs.title })
    .from(schema.applications).innerJoin(schema.jobs, eq(schema.jobs.id, schema.applications.jobId))
    .where(and(eq(schema.applications.userId, userId), sql`${schema.applications.status} not in ('new','skipped')`))
    .orderBy(desc(sql`coalesce(${schema.applications.appliedAt}, ${schema.applications.statusAt})`)).limit(150);
}

export async function readEmail(userId: string, e: EmailInput): Promise<EmailReading | null> {
  const apps = await recentApplications(userId);
  const list = apps.map((a) => `${a.id} | ${a.company} | ${a.title} | ${a.status}${a.appliedAt ? ` | applied ${a.appliedAt.toISOString().slice(0, 10)}` : ""}`).join("\n");
  const received = e.receivedAt ? new Date(e.receivedAt) : new Date();
  const tz = await userTz(userId);
  const out = await structured({
    schema: Reading, system: SYSTEM, model: MODEL_FAST(), effort: "low", maxTokens: 3000,
    user: `<applications>\n${list || "(none yet)"}\n</applications>\n\n<email>\nFrom: ${e.fromName ? `${e.fromName} <${e.from}>` : e.from}\nReceived: ${received.toISOString()} (${received.toLocaleString("en-GB", { timeZone: tz, weekday: "long", hour: "2-digit", minute: "2-digit" })}, timezone ${tz})\nSubject: ${e.subject ?? ""}\n\n${(e.body || e.snippet || "").slice(0, 12000)}\n</email>`,
  });
  if (out?.applicationId && !apps.some((a) => a.id === out.applicationId)) out.applicationId = null;
  return out;
}

/* ---------- Effects ---------- */

const RANK: Record<string, number> = { applied: 1, acknowledged: 2, assessment: 3, interview: 4, offer: 5, hired: 6 };
const rank = (s: string) => RANK[s] ?? 0;
const KIND_STATUS: Partial<Record<EmailKind, string>> = { acknowledgement: "acknowledged", assessment: "assessment", interview: "interview", offer: "offer", rejection: "rejected" };
const IMPORTANT: EmailKind[] = ["interview", "offer", "info_request"];

const validDate = (s?: string | null) => { if (!s) return null; const d = new Date(s); return Number.isNaN(d.getTime()) ? null : d; };

async function applyEffects(actor: Actor, userId: string, email: typeof schema.emails.$inferSelect, r: Partial<EmailReading> & { kind: EmailKind }) {
  const appId = email.applicationId;
  const [app] = appId ? await db.select().from(schema.applications).where(and(eq(schema.applications.id, appId), eq(schema.applications.userId, userId))) : [];
  const [job] = app ? await db.select({ title: schema.jobs.title, company: schema.jobs.companyName }).from(schema.jobs).where(eq(schema.jobs.id, app.jobId)) : [];
  const company = job?.company ?? r.company ?? email.fromName ?? domainOf(email.fromAddr ?? "");
  const role = job?.title ?? r.role ?? null;
  const what = `${company}${role ? ` (${role})` : ""}`;
  let updated = false;

  // Application status: forward only; rejection from anything below offer.
  if (app) {
    const target = KIND_STATUS[r.kind];
    const extra: Partial<typeof schema.applications.$inferInsert> = { lastEmailAt: email.receivedAt ?? new Date(), ...(r.nextStep ? { nextStep: r.nextStep } : {}) };
    if (target && !["withdrawn", "hired"].includes(app.status) &&
      ((target === "rejected" && rank(app.status) < RANK.offer && app.status !== "rejected") || (target !== "rejected" && rank(target) > rank(app.status)))) {
      if (!app.appliedAt && target !== "rejected") extra.appliedAt = email.receivedAt ?? new Date();
      if (target === "rejected") extra.nextStep = null;
      await setStatus(actor, userId, app.id, target, `email: ${r.summary ?? email.subject ?? r.kind}`.slice(0, 300), extra);
      if (target === "rejected") {
        // Nothing left to do for this application: cancel pending interviews and open tasks.
        await db.update(schema.interviews).set({ status: "cancelled" }).where(and(eq(schema.interviews.applicationId, app.id), inArray(schema.interviews.status, ["to_schedule", "scheduled"])));
        await db.update(schema.tasks).set({ status: "cancelled", result: "Rejected by email", doneAt: new Date() }).where(and(eq(schema.tasks.applicationId, app.id), eq(schema.tasks.status, "todo")));
      }
      updated = true;
    } else {
      await db.update(schema.applications).set(extra).where(eq(schema.applications.id, app.id));
    }
  }

  // Interviews
  if (r.kind === "interview") {
    const iv = r.interview ?? null;
    const startAt = validDate(iv?.startAt), endAt = validDate(iv?.endAt);
    const [existing] = await db.select().from(schema.interviews).where(and(eq(schema.interviews.userId, userId),
      appId ? eq(schema.interviews.applicationId, appId) : sql`false`, inArray(schema.interviews.status, ["to_schedule", "scheduled"])));
    const fields = {
      applicationId: appId, title: `${iv?.format ? iv.format[0].toUpperCase() + iv.format.slice(1) : "Interview"}: ${what}`,
      kind: /screen|phone/i.test(iv?.format ?? "") ? "screen" : /technical/i.test(iv?.format ?? "") ? "technical" : "interview",
      ...(startAt ? { startAt, endAt: endAt ?? new Date(startAt.getTime() + 45 * 60_000), status: "scheduled" } : {}),
      ...(iv?.location ? { location: iv.location } : {}), ...(iv?.joinUrl ? { joinUrl: iv.joinUrl } : {}), ...(iv?.withWhom ? { withWhom: iv.withWhom } : {}),
      notes: [r.summary, iv?.schedulingLink ? `Book here: ${iv.schedulingLink}` : "", iv?.proposedTimes?.length ? `Times offered: ${iv.proposedTimes.join("; ")}` : ""].filter(Boolean).join("\n"),
    };
    const saved = existing
      ? await saveInterview(actor, userId, existing.id, existing.startAt && !startAt ? { ...fields, startAt: existing.startAt, endAt: existing.endAt, status: existing.status } : fields)
      : await saveInterview(actor, userId, null, { ...fields, status: startAt ? "scheduled" : "to_schedule" });
    const tz = await userTz(userId);
    const todo = startAt
      ? `confirmed for ${startAt.toLocaleString("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}: prepare`
      : iv?.schedulingLink ? "book a slot with their link" : iv?.proposedTimes?.length ? "pick one of the times they offered" : "reply to arrange it";
    await ensureTask(actor, userId, { kind: "interview", priority: 1, title: `Interview: ${what} — ${todo}`, description: [r.summary, r.nextStep, iv?.schedulingLink, iv?.joinUrl].filter(Boolean).join("\n"), applicationId: appId, emailId: email.id });
    void saved;
    updated = true;
  } else if (r.kind === "offer") {
    await ensureTask(actor, userId, { kind: "reply", priority: 1, title: `Offer from ${what}: read and decide`, description: [r.summary, r.nextStep].filter(Boolean).join("\n"), applicationId: appId, emailId: email.id });
    updated = true;
  } else if (r.kind === "assessment") {
    await ensureTask(actor, userId, { kind: "todo", priority: 1, title: `Assessment for ${what}`, description: [r.summary, r.nextStep].filter(Boolean).join("\n"), applicationId: appId, emailId: email.id });
    updated = true;
  } else if (r.kind === "recruiter") {
    await ensureTask(actor, userId, { kind: "reply", priority: 3, title: `Recruiter: ${what} — interested?`, description: r.summary ?? null, applicationId: appId, emailId: email.id });
    updated = true;
  } else if (r.kind === "info_request" || (r.needsReply && !["rejection", "job_alert", "acknowledgement"].includes(r.kind))) {
    await ensureTask(actor, userId, { kind: "reply", priority: r.kind === "info_request" ? 1 : 2, title: `Reply to ${what}: ${r.summary ?? email.subject ?? ""}`.slice(0, 200), description: r.nextStep ?? null, applicationId: appId, emailId: email.id });
    updated = true;
  }
  return updated;
}

/** What the agent should do with the email in the mailbox: the user's label, and archive unless it matters. */
async function housekeeping(userId: string, kind: EmailKind | "ignored") {
  if (kind === "ignored") return null;
  const s = await getSettings(userId);
  return { label: s.emailLabel || "Job Applications", archive: s.emailArchive && !(s.keepImportantInInbox && IMPORTANT.includes(kind as EmailKind)) };
}

/* ---------- Entry points ---------- */

/** The agent's own reading of an email (any field may be left out). */
export type AgentReading = Partial<Omit<EmailReading, "isJobRelated">> & { isJobRelated?: boolean; kind?: EmailKind };

/**
 * One email in. Idempotent on (user, messageId). Returns isJob false when it isn't about the job search, and the
 * mailbox housekeeping for the agent to apply (label, archive).
 */
export async function ingestEmail(actor: Actor, userId: string, e: EmailInput & { reading?: AgentReading }) {
  if (!e.messageId) throw new Error("messageId is required (the mailbox's id for this email)");
  const [have] = await db.select().from(schema.emails).where(and(eq(schema.emails.userId, userId), eq(schema.emails.messageId, e.messageId)));
  if (have) return { id: have.id, kind: have.kind ?? "other", applicationId: have.applicationId, isJob: have.kind !== "ignored", housekeeping: await housekeeping(userId, (have.kind ?? "other") as EmailKind) };
  const receivedAt = e.receivedAt ? new Date(e.receivedAt) : new Date();
  let r: (Partial<EmailReading> & { kind: EmailKind; isJobRelated: boolean }) | null = null;
  if (e.reading?.kind) {
    const apps = e.reading.applicationId ? await recentApplications(userId) : [];
    r = { needsReply: false, summary: e.subject ?? e.reading.kind, ...e.reading, kind: e.reading.kind, isJobRelated: e.reading.isJobRelated ?? true,
      applicationId: e.reading.applicationId && apps.some((a) => a.id === e.reading!.applicationId) ? e.reading.applicationId : null };
  } else if (aiEnabled()) r = await readEmail(userId, e);
  if (r && !r.isJobRelated) {
    const [row] = await db.insert(schema.emails).values({ userId, messageId: e.messageId, threadId: e.threadId ?? null, fromAddr: e.from, fromName: e.fromName ?? null, subject: e.subject ?? null, receivedAt, kind: "ignored", summary: r.summary ?? null, handledAt: new Date() }).onConflictDoNothing().returning();
    return { id: row?.id ?? "", kind: "ignored", applicationId: null, isJob: false, housekeeping: null };
  }
  const kind: EmailKind = r?.kind ?? "other";
  const [row] = await db.insert(schema.emails).values({
    userId, messageId: e.messageId, threadId: e.threadId ?? null, fromAddr: e.from, fromName: e.fromName ?? null, subject: e.subject ?? null,
    snippet: (e.snippet ?? e.body.slice(0, 200)).replace(/\s+/g, " ").trim(), body: e.body.slice(0, 20000), receivedAt, kind,
    summary: r?.summary ?? "Not sorted yet: the agent should classify it (do setEmailKind)",
    applicationId: r?.applicationId ?? null, needsReply: !!r?.needsReply, details: r ? (r as unknown as Record<string, unknown>) : null,
  }).onConflictDoNothing().returning();
  if (!row) { const [again] = await db.select().from(schema.emails).where(and(eq(schema.emails.userId, userId), eq(schema.emails.messageId, e.messageId))); return { id: again.id, kind: again.kind ?? "other", applicationId: again.applicationId, isJob: true, housekeeping: await housekeeping(userId, kind) }; }
  await log(userId, actor, "email.received", `Email from ${e.fromName ?? e.from}: ${r?.summary ?? e.subject ?? ""}`.slice(0, 300), { entityType: "email", entityId: row.id, applicationId: row.applicationId });
  if (r) await applyEffects(actor, userId, row, r);
  await db.update(schema.emails).set({ handledAt: r ? new Date() : null }).where(eq(schema.emails.id, row.id));
  return { id: row.id, kind, applicationId: row.applicationId, isJob: true, housekeeping: await housekeeping(userId, kind) };
}

/** Manual correction from the UI: change the kind (and/or the application) and re-apply the effects. */
export async function setEmailKind(actor: Actor, userId: string, emailId: string, kind: EmailKind, applicationId?: string | null) {
  const [em] = await db.select().from(schema.emails).where(and(eq(schema.emails.id, emailId), eq(schema.emails.userId, userId)));
  if (!em) throw new Error("Email not found");
  if (applicationId) {
    const [a] = await db.select({ id: schema.applications.id }).from(schema.applications).where(and(eq(schema.applications.id, applicationId), eq(schema.applications.userId, userId)));
    if (!a) throw new Error("Application not found");
  }
  const [row] = await db.update(schema.emails).set({ kind, ...(applicationId !== undefined ? { applicationId } : {}) }).where(eq(schema.emails.id, emailId)).returning();
  // Tasks this email created follow it to the application, so they show (and get closed) with that application.
  if (applicationId) await db.update(schema.tasks).set({ applicationId }).where(and(eq(schema.tasks.emailId, emailId), eq(schema.tasks.userId, userId)));
  await log(userId, actor, "email.reclassified", `Email "${em.subject ?? ""}" marked as ${kind}`.slice(0, 300), { entityType: "email", entityId: emailId, applicationId: row.applicationId });
  const prev = (em.details ?? {}) as Partial<EmailReading>;
  await applyEffects(actor, userId, row, { ...prev, kind, summary: prev.summary ?? em.summary ?? em.subject ?? kind, needsReply: em.needsReply });
  await db.update(schema.emails).set({ handledAt: new Date() }).where(eq(schema.emails.id, emailId));
  return { ...row, housekeeping: await housekeeping(userId, kind) };
}
