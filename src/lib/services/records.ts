/** Writes shared by the UI, the CLI (the agent) and the worker. Every one is logged. All scoped by userId. */
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { log, type Actor } from "./log";
import { baseResume } from "./profile";

const now = () => new Date();

/* ---------- Tasks ---------- */
export type NewTask = { title: string; description?: string | null; assignee?: "human" | "agent"; kind?: string; priority?: number; applicationId?: string | null; answerId?: string | null; emailId?: string | null; dueAt?: Date | null };

export async function createTask(actor: Actor, userId: string, t: NewTask) {
  const [row] = await db.insert(schema.tasks).values({ userId, ...t, assignee: t.assignee ?? "human" }).returning();
  await log(userId, actor, "task.created", `Task${row.assignee === "agent" ? " for the agent" : ""}: ${row.title}`, { entityType: "task", entityId: row.id, applicationId: row.applicationId });
  return row;
}

/** One open task per (kind, application/answer/email): never pile duplicates. */
export async function ensureTask(actor: Actor, userId: string, t: NewTask) {
  const [have] = await db.select().from(schema.tasks).where(and(
    eq(schema.tasks.userId, userId), eq(schema.tasks.status, "todo"), eq(schema.tasks.kind, t.kind ?? "todo"),
    t.applicationId ? eq(schema.tasks.applicationId, t.applicationId) : sql`true`,
    t.answerId ? eq(schema.tasks.answerId, t.answerId) : sql`true`,
    t.emailId ? eq(schema.tasks.emailId, t.emailId) : sql`true`,
    // A task tied to nothing is the same task only if it has the same title.
    !t.applicationId && !t.answerId && !t.emailId ? eq(schema.tasks.title, t.title) : sql`true`,
  ));
  if (have) return have;
  // One email gives one task of a kind, ever: re-reading or re-linking it (setEmailKind) must not reopen work already done.
  if (t.emailId) {
    const [handled] = await db.select().from(schema.tasks).where(and(eq(schema.tasks.userId, userId), eq(schema.tasks.emailId, t.emailId), eq(schema.tasks.kind, t.kind ?? "todo")));
    if (handled) return handled;
  }
  return createTask(actor, userId, t);
}

export async function completeTask(actor: Actor, userId: string, id: string, result?: string | null, status: "done" | "cancelled" = "done") {
  const [row] = await db.update(schema.tasks).set({ status, result: result ?? null, doneAt: now() }).where(and(eq(schema.tasks.id, id), eq(schema.tasks.userId, userId))).returning();
  if (!row) throw new Error("Task not found");
  await log(userId, actor, "task.done", `${status === "done" ? "Done" : "Dropped"}: ${row.title}${result ? ` (${result.slice(0, 80)})` : ""}`, { entityType: "task", entityId: id, applicationId: row.applicationId });
  return row;
}

/* ---------- Answer bank ---------- */

/** A form question we couldn't answer from the profile: saved once, the user answers it in Profile → Answers. */
export async function askQuestion(userId: string, question: string, applicationId?: string | null) {
  const q = question.trim().slice(0, 500);
  const [have] = await db.select().from(schema.answers).where(and(eq(schema.answers.userId, userId), sql`lower(${schema.answers.question}) = lower(${q})`));
  if (have) return have;
  const [row] = await db.insert(schema.answers).values({ userId, question: q, applicationId: applicationId ?? null }).returning();
  await ensureTask("system", userId, { kind: "answer", title: `Answer a form question: "${q.slice(0, 90)}"`, description: "An application form asked this and your profile doesn't say. Answer it once in Profile → Answers: every future form reuses it.", answerId: row.id, applicationId, priority: 1 });
  return row;
}

export async function answerQuestion(actor: Actor, userId: string, id: string, answer: string) {
  const [row] = await db.update(schema.answers).set({ answer, answeredAt: now() }).where(and(eq(schema.answers.id, id), eq(schema.answers.userId, userId))).returning();
  if (!row) throw new Error("Question not found");
  await db.update(schema.tasks).set({ status: "done", doneAt: now(), result: "answered" }).where(and(eq(schema.tasks.answerId, id), eq(schema.tasks.status, "todo")));
  // Applications waiting on this answer can go again.
  const waiting = await db.update(schema.applications).set({ status: "ready", statusReason: null, statusAt: now() })
    .where(and(eq(schema.applications.userId, userId), eq(schema.applications.status, "needs_info"))).returning({ id: schema.applications.id });
  await log(userId, actor, "answer.saved", `Answer saved: "${row.question.slice(0, 80)}"${waiting.length ? `; ${waiting.length} application(s) back in the queue` : ""}`, { entityType: "answer", entityId: id });
  return row;
}

export async function addAnswer(actor: Actor, userId: string, question: string, answer: string) {
  const [row] = await db.insert(schema.answers).values({ userId, question: question.trim(), answer, answeredAt: now() }).returning();
  await log(userId, actor, "answer.saved", `Answer saved: "${question.slice(0, 80)}"`, { entityType: "answer", entityId: row.id });
  return row;
}

export async function deleteAnswer(actor: Actor, userId: string, id: string) {
  await db.delete(schema.answers).where(and(eq(schema.answers.id, id), eq(schema.answers.userId, userId)));
  await log(userId, actor, "answer.deleted", "Saved answer deleted", { entityType: "answer", entityId: id });
}

/* ---------- Blocklist ---------- */

export async function blockCompany(actor: Actor, userId: string, v: { name: string; domain?: string | null; reason?: string | null }) {
  const domain = v.domain?.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0] || null;
  const [row] = await db.insert(schema.blocklist).values({ userId, name: v.name.trim(), domain, reason: v.reason ?? null }).returning();
  // Stop anything not yet sent to that company.
  const { normCompany } = await import("./matching");
  const pending = await db.select({ id: schema.applications.id, company: schema.jobs.companyName }).from(schema.applications).innerJoin(schema.jobs, eq(schema.jobs.id, schema.applications.jobId))
    .where(and(eq(schema.applications.userId, userId), sql`${schema.applications.status} in ('new','queued','ready','manual','needs_info','failed')`));
  const n = normCompany(row.name);
  let stopped = 0;
  for (const p of pending) if (n && normCompany(p.company).startsWith(n)) { await setStatus("system", userId, p.id, "skipped", `on your blocklist (${row.name})`); stopped++; }
  await log(userId, actor, "blocklist.added", `Blocked ${row.name}${domain ? ` (${domain})` : ""}${stopped ? `; ${stopped} pending application(s) skipped` : ""}`, { entityType: "blocklist", entityId: row.id });
  return row;
}

export async function unblockCompany(actor: Actor, userId: string, id: string) {
  const [row] = await db.delete(schema.blocklist).where(and(eq(schema.blocklist.id, id), eq(schema.blocklist.userId, userId))).returning();
  if (row) await log(userId, actor, "blocklist.removed", `Unblocked ${row.name}`, { entityType: "blocklist", entityId: id });
}

/* ---------- Searches ---------- */
export type SearchInput = Partial<Omit<typeof schema.searches.$inferInsert, "id" | "userId" | "createdAt">>;

export async function saveSearch(actor: Actor, userId: string, id: string | null, v: SearchInput) {
  if (id) {
    // New titles or country: the next run reads every company board again (see runSearchNow / tickUser).
    const [old] = await db.select().from(schema.searches).where(and(eq(schema.searches.id, id), eq(schema.searches.userId, userId)));
    const changed = <T,>(next: T | undefined, prev: T | undefined) => next !== undefined && JSON.stringify(next) !== JSON.stringify(prev);
    const refetch = !!old && (changed(v.titles, old.titles) || changed(v.excludeTitles, old.excludeTitles) || changed(v.country, old.country) || (v.active === true && !old.active));
    const [row] = await db.update(schema.searches).set(refetch ? { ...v, lastRunAt: null } : v).where(and(eq(schema.searches.id, id), eq(schema.searches.userId, userId))).returning();
    if (!row) throw new Error("Search not found");
    await log(userId, actor, "search.updated", `Search updated: ${row.name}`, { entityType: "search", entityId: id });
    return row;
  }
  // A new search starts from a copy of the top search's base CV (edit it on the search page).
  const resume = v.resume ?? (await baseResume(userId));
  const [row] = await db.insert(schema.searches).values({ userId, name: v.name ?? "New search", ...v, resume }).returning();
  await log(userId, actor, "search.created", `Search created: ${row.name}`, { entityType: "search", entityId: row.id });
  return row;
}

export async function deleteSearch(actor: Actor, userId: string, id: string) {
  const [row] = await db.delete(schema.searches).where(and(eq(schema.searches.id, id), eq(schema.searches.userId, userId))).returning();
  if (row) await log(userId, actor, "search.deleted", `Search deleted: ${row.name}`, { entityType: "search", entityId: id });
}

/* ---------- Applications ---------- */

export async function setStatus(actor: Actor, userId: string, id: string, status: string, reason?: string | null, extra: Partial<typeof schema.applications.$inferInsert> = {}) {
  const [row] = await db.update(schema.applications).set({ status, statusReason: reason ?? null, statusAt: now(), ...extra })
    .where(and(eq(schema.applications.id, id), eq(schema.applications.userId, userId))).returning();
  if (!row) throw new Error("Application not found");
  const [j] = await db.select({ title: schema.jobs.title, company: schema.jobs.companyName }).from(schema.jobs).where(eq(schema.jobs.id, row.jobId));
  await log(userId, actor, "application.status", `${j?.title} at ${j?.company}: ${status}${reason ? ` (${reason})` : ""}`, { entityType: "application", entityId: id, applicationId: id });
  return row;
}

/** "Apply anyway": overrides score / cooldown / duplicate rules (never the blocklist). */
export async function forceApply(actor: Actor, userId: string, id: string) {
  const [a] = await db.select().from(schema.applications).where(and(eq(schema.applications.id, id), eq(schema.applications.userId, userId)));
  if (!a) throw new Error("Application not found");
  const [j] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, a.jobId));
  const { ruleCheck } = await import("./matching");
  const block = await ruleCheck(userId, j, null, { forced: true, appId: id });
  if (block) throw new Error(`Can't apply: ${block}`);
  return setStatus(actor, userId, id, a.score == null ? "new" : "queued", null, { forced: true });
}

export async function addNote(actor: Actor, userId: string, id: string, note: string) {
  const [a] = await db.select({ notes: schema.applications.notes }).from(schema.applications).where(and(eq(schema.applications.id, id), eq(schema.applications.userId, userId)));
  if (!a) throw new Error("Application not found");
  const stamp = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" }).format(now());
  const notes = `${a.notes ? a.notes + "\n" : ""}${stamp}: ${note}`;
  await db.update(schema.applications).set({ notes }).where(eq(schema.applications.id, id));
  await log(userId, actor, "application.note", `Note: ${note.slice(0, 100)}`, { entityType: "application", entityId: id, applicationId: id });
}

/** Add a job by hand (a link the user found): goes through the same fit check and apply flow. */
export async function addJobByUrl(actor: Actor, userId: string, v: { url: string; title: string; company: string; description?: string; location?: string; workplace?: string }) {
  const { upsertJob } = await import("@/lib/sources/catalogue");
  const { job } = await upsertJob({ source: "manual", externalId: v.url, title: v.title, company: { name: v.company }, description: v.description ?? null, location: v.location ?? null, workplace: v.workplace ?? null, url: v.url, applyUrl: v.url });
  await (await import("@/lib/sources/boards")).learnBoard(v.url, v.company);
  const [row] = await db.insert(schema.applications).values({ userId, jobId: job.id, status: "new", forced: true }).onConflictDoNothing().returning();
  await log(userId, actor, "job.added", `Job added by hand: ${v.title} at ${v.company}`, { entityType: "application", entityId: row?.id, applicationId: row?.id });
  return row;
}

/* ---------- Interviews ---------- */
export async function saveInterview(actor: Actor, userId: string, id: string | null, v: Partial<typeof schema.interviews.$inferInsert>) {
  if (id) {
    const [row] = await db.update(schema.interviews).set(v).where(and(eq(schema.interviews.id, id), eq(schema.interviews.userId, userId))).returning();
    await log(userId, actor, "interview.updated", `Interview updated: ${row?.title}`, { entityType: "interview", entityId: id, applicationId: row?.applicationId });
    return row;
  }
  const [row] = await db.insert(schema.interviews).values({ userId, title: v.title ?? "Interview", ...v }).returning();
  await log(userId, actor, "interview.created", `Interview: ${row.title}${row.startAt ? ` on ${row.startAt.toISOString().slice(0, 16)}` : ""}`, { entityType: "interview", entityId: row.id, applicationId: row.applicationId });
  return row;
}
