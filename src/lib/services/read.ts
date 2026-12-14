/** Read models for the agent (CLI + API): the same data the user sees, always scoped to one user. */
import { and, desc, eq, getTableColumns, gte, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { db, schema } from "@/db/client";
import { SENT } from "@/lib/constants";
import { aiEnabled } from "@/lib/ai";
import { localNow } from "@/lib/time";
import { feedKey, feedLeft } from "@/lib/sources/feed";
import { feedOffer } from "./offer";
import { dailyStats } from "./pipeline";
import { getProfile, userTz } from "./profile";

/** Resources the agent can list/show. `owned` = filtered by userId. jobs/companies are the shared catalogue. */
export const RESOURCES: Record<string, { table: PgTable; owned: boolean }> = {
  applications: { table: schema.applications, owned: true }, searches: { table: schema.searches, owned: true },
  tasks: { table: schema.tasks, owned: true }, emails: { table: schema.emails, owned: true }, interviews: { table: schema.interviews, owned: true },
  answers: { table: schema.answers, owned: true }, blocklist: { table: schema.blocklist, owned: true }, documents: { table: schema.documents, owned: true },
  activities: { table: schema.activities, owned: true }, boards: { table: schema.boards, owned: false },
  jobs: { table: schema.jobs, owned: false }, companies: { table: schema.companies, owned: false },
};

const HIDE = new Set(["data", "raw"]);

export async function list(userId: string, resource: string, filters: Record<string, string> = {}, limit = 50) {
  const r = RESOURCES[resource];
  if (!r) throw new Error(`Unknown resource ${resource}. Known: ${Object.keys(RESOURCES).join(", ")}`);
  const cols = getTableColumns(r.table) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const where: SQL[] = [];
  if (r.owned) where.push(eq(cols.userId, userId));
  for (const [k, v] of Object.entries(filters)) {
    if (k === "q") {
      const like = ["name", "title", "subject", "question", "summary", "companyName"].filter((c) => cols[c]).map((c) => ilike(cols[c], `%${v}%`));
      if (like.length) where.push(or(...like)!);
    } else if (cols[k]) where.push(v === "null" ? sql`${cols[k]} is null` : v.includes(",") ? inArray(cols[k], v.split(",")) : eq(cols[k], v));
  }
  const pick = Object.fromEntries(Object.entries(cols).filter(([k]) => !HIDE.has(k) && !(resource === "jobs" && k === "description")));
  const order = cols.createdAt ? desc(cols.createdAt) : cols.firstSeenAt ? desc(cols.firstSeenAt) : cols.id;
  return db.select(pick).from(r.table).where(where.length ? and(...where) : undefined).orderBy(order).limit(limit);
}

export async function show(userId: string, resource: string, id: string) {
  if (resource === "applications") {
    const [a] = await db.select().from(schema.applications).where(and(eq(schema.applications.id, id), eq(schema.applications.userId, userId)));
    if (!a) return null;
    const [job] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, a.jobId));
    const [emails, interviews, tasks, docs, timeline] = await Promise.all([
      db.select({ id: schema.emails.id, from: schema.emails.fromAddr, subject: schema.emails.subject, kind: schema.emails.kind, summary: schema.emails.summary, at: schema.emails.receivedAt }).from(schema.emails).where(eq(schema.emails.applicationId, id)),
      db.select().from(schema.interviews).where(eq(schema.interviews.applicationId, id)),
      db.select().from(schema.tasks).where(eq(schema.tasks.applicationId, id)),
      db.select({ id: schema.documents.id, kind: schema.documents.kind, filename: schema.documents.filename, createdAt: schema.documents.createdAt }).from(schema.documents).where(eq(schema.documents.applicationId, id)),
      db.select().from(schema.activities).where(eq(schema.activities.applicationId, id)).orderBy(desc(schema.activities.createdAt)).limit(30),
    ]);
    return { ...a, job: job ? { ...job, raw: undefined } : null, emails, interviews, tasks, documents: docs, timeline };
  }
  const r = RESOURCES[resource];
  if (!r) throw new Error(`Unknown resource ${resource}`);
  const cols = getTableColumns(r.table) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const pick = Object.fromEntries(Object.entries(cols).filter(([k]) => !HIDE.has(k)));
  const [row] = await db.select(pick).from(r.table).where(and(eq(cols.id, id), r.owned ? eq(cols.userId, userId) : undefined));
  return row ?? null;
}

/** The brief: what needs doing now, for one user. Start every agent session with this. */
export async function brief(userId: string) {
  const A = schema.applications;
  const { midnight, tz } = localNow(await userTz(userId));
  const weekAgo = new Date(Date.now() - 7 * 864e5);
  const [counts, humanTasks, agentTasks, unanswered, manual, failed, replies, interviews, searches, heartbeat, today, settings] = await Promise.all([
    db.select({ status: A.status, n: sql<number>`count(*)::int` }).from(A).where(eq(A.userId, userId)).groupBy(A.status),
    db.select({ id: schema.tasks.id, kind: schema.tasks.kind, title: schema.tasks.title, priority: schema.tasks.priority, applicationId: schema.tasks.applicationId }).from(schema.tasks).where(and(eq(schema.tasks.userId, userId), eq(schema.tasks.status, "todo"), eq(schema.tasks.assignee, "human"))).orderBy(schema.tasks.priority),
    db.select().from(schema.tasks).where(and(eq(schema.tasks.userId, userId), eq(schema.tasks.status, "todo"), eq(schema.tasks.assignee, "agent"))).orderBy(schema.tasks.priority),
    db.select({ id: schema.answers.id, question: schema.answers.question }).from(schema.answers).where(and(eq(schema.answers.userId, userId), sql`${schema.answers.answer} is null`)),
    db.select({ id: A.id, reason: A.statusReason, title: schema.jobs.title, company: schema.jobs.companyName, url: schema.jobs.url }).from(A).innerJoin(schema.jobs, eq(schema.jobs.id, A.jobId)).where(and(eq(A.userId, userId), eq(A.status, "manual"))).limit(20),
    db.select({ id: A.id, reason: A.statusReason, attempts: A.attempts, title: schema.jobs.title, company: schema.jobs.companyName }).from(A).innerJoin(schema.jobs, eq(schema.jobs.id, A.jobId)).where(and(eq(A.userId, userId), eq(A.status, "failed"))).limit(20),
    db.select({ id: schema.emails.id, from: schema.emails.fromAddr, subject: schema.emails.subject, kind: schema.emails.kind, summary: schema.emails.summary }).from(schema.emails).where(and(eq(schema.emails.userId, userId), eq(schema.emails.needsReply, true), sql`${schema.emails.handledAt} is null`)),
    db.select().from(schema.interviews).where(and(eq(schema.interviews.userId, userId), inArray(schema.interviews.status, ["scheduled", "to_schedule"]))).orderBy(schema.interviews.startAt),
    db.select({ id: schema.searches.id, name: schema.searches.name, active: schema.searches.active, priority: schema.searches.priority, lastRunAt: schema.searches.lastRunAt }).from(schema.searches).where(eq(schema.searches.userId, userId)).orderBy(schema.searches.priority),
    db.select().from(schema.settings).where(eq(schema.settings.key, "worker.heartbeat")),
    dailyStats(userId),
    db.select().from(schema.userSettings).where(eq(schema.userSettings.userId, userId)),
  ]);
  // Agent mode: the fit checks, CVs and sends waiting for the agent (forced = asked by the user: first).
  const waiting = (status: string, n: number) => db.select({ id: A.id, forced: A.forced, score: A.score, title: schema.jobs.title, company: schema.jobs.companyName, url: sql<string>`coalesce(${schema.jobs.applyUrl}, ${schema.jobs.url})` })
    .from(A).innerJoin(schema.jobs, eq(schema.jobs.id, A.jobId)).leftJoin(schema.searches, eq(schema.searches.id, A.searchId))
    .where(and(eq(A.userId, userId), eq(A.status, status))).orderBy(desc(A.forced), sql`${schema.searches.priority} asc nulls last`, sql`${A.score} desc nulls last`).limit(n);
  const [toScore, toPrepare, toSend, profile, hasFeed, offer, left] = await Promise.all([waiting("new", 15), waiting("queued", 10), waiting("ready", 10), getProfile(userId), feedKey(), feedOffer(userId, { forAgent: true }), feedLeft()]);
  const [{ week }] = await db.select({ week: sql<number>`count(*)::int` }).from(A).where(and(eq(A.userId, userId), gte(A.appliedAt, weekAgo)));
  const byStatus = Object.fromEntries(counts.map((c) => [c.status, c.n]));
  return {
    at: new Date().toISOString(), timezone: tz, dayStart: midnight.toISOString(),
    mode: aiEnabled() ? "autopilot (the app checks fit, tailors and fills forms itself)" : "agent (you check fit, tailor and fill forms: see toScore, toPrepare, toSend)",
    feed: hasFeed ? (!left ? "connected" : left.left ? `connected: ${left.left} of ${left.limit} jobs left` : "connected, but every job in the pack is used: free company boards only. Tell the user once; another pack adds up (https://openseeker.app/feed?ref=app-renew)") : "not connected: free company boards only",
    ...(offer ? { feedOffer: { ...offer, howTo: "Tell the user once, in your own words: free boards vs Feed for their search, 2-3 of the examples (company names come with the Feed), and that it's a paid, optional pack. Then do feedOffer {\"answer\":\"told\"}. If they say no: {\"answer\":\"no\"} and drop it." } } : {}),
    setup: { profile: !!(profile.firstName && profile.email), searches: searches.length, activeSearches: searches.filter((x) => x.active).length },
    ...(aiEnabled() ? { worker: heartbeat[0]?.value ?? "never ran" } : { startHere: "Run do tick {} first in every session: it reads the company boards that are due, runs due searches (and the Feed) and matches new jobs. Nothing runs between your sessions." }),
    autoApply: settings[0]?.autoApply ?? false, reviewCompanies: settings[0]?.reviewCompanies ?? [],
    applied: { today: today.appliedToday, cap: today.cap, last7days: week, totalSent: SENT.reduce((n, s) => n + (byStatus[s] ?? 0), 0) },
    pipeline: byStatus, searches, ...(aiEnabled() ? {} : { toScore, toPrepare, toSend }), agentTasks, humanTasks, unansweredQuestions: unanswered, applyManually: manual, failed, emailsNeedingReply: replies, interviews,
  };
}

/** Read-only SQL: a single SELECT/WITH in a READ ONLY transaction. */
export async function readOnlySql(q: string) {
  if (!/^\s*(select|with)\b/i.test(q) || /;\s*\S/.test(q)) throw new Error("Read-only: a single SELECT/WITH statement only");
  const { pg } = await import("@/db/client");
  return pg.begin(async (tx) => {
    await tx.unsafe("set transaction read only");
    await tx.unsafe("set local statement_timeout = 15000");
    return tx.unsafe(q);
  });
}
