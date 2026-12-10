/**
 * The pipeline, run by the worker every minute (scripts/worker.ts) and on demand from the UI / CLI:
 *
 *   sources (free company boards + the optional Feed) → matchJobs (rules) → fit check → tailored CV → apply → emails
 *
 * Two ways to run:
 *  - Agent mode (no ANTHROPIC_API_KEY): the worker only collects and matches jobs. The user's agent (Claude Code,
 *    Codex…) does the thinking in its sessions: fit checks (do recordFit), tailoring (do prepare with a tailoring),
 *    filling forms in its browser, reading emails. `brief` lists what is waiting for it.
 *  - Autopilot (ANTHROPIC_API_KEY set): the worker also checks fit, tailors and fills forms on its own.
 *
 * Applying respects: auto-apply switch (off = the user reviews each one), "always review" companies, the optional
 * daily cap, sending hours (user's timezone) and spacing.
 */
import { and, asc, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { MIN_APPLY_GAP_MIN } from "@/lib/constants";
import { aiEnabled } from "@/lib/ai";
import { localNow } from "@/lib/time";
import { fetchFeed, feedKey } from "@/lib/sources/feed";
import { refreshBoards } from "@/lib/sources/boards";
import { isPostingOpen } from "@/lib/sources/platform";
import { closeStale, matchJobs, matchesSearch, normCompany } from "./matching";
import { scoreApplication } from "./fit";
import { prepareApplication, type Tailoring } from "./tailor";
import { baseResume, getSettings, userTz } from "./profile";
import { log, type Actor } from "./log";
import { ensureTask, setStatus } from "./records";

type User = typeof schema.users.$inferSelect;

export const activeUser = (u: User) => !u.disabled;

export async function dailyStats(userId: string) {
  const s = await getSettings(userId);
  const { midnight } = localNow(await userTz(userId));
  // Every application sent today counts, whatever the channel (form filler, the agent in its browser, by hand).
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.applications).where(and(eq(schema.applications.userId, userId), gte(schema.applications.appliedAt, midnight)));
  return { appliedToday: n, cap: s.dailyCap ?? null };
}

/* ---------- Searches ---------- */

async function ownSearch(userId: string, searchId: string) {
  const [s] = await db.select().from(schema.searches).where(and(eq(schema.searches.id, searchId), eq(schema.searches.userId, userId)));
  if (!s) throw new Error("Search not found");
  return s;
}

/** Run one search now: free boards (the ones due) + the Feed when there's a key, then match. */
export async function runSearchNow(actor: Actor, userId: string, searchId: string) {
  const s = await ownSearch(userId, searchId);
  const settings = await getSettings(userId);
  // Never run (new, or its titles/country changed): read every board again, not only the ones due.
  const boards = await refreshBoards({ everyHours: Math.max(1, settings.searchEveryHours), limit: 1000, force: !s.lastRunAt });
  let feed: Awaited<ReturnType<typeof fetchFeed>> | { error: string } | null = null;
  if (await feedKey()) feed = await fetchFeed(s).catch((e) => ({ error: (e as Error).message }));
  await db.update(schema.searches).set({ lastRunAt: new Date() }).where(eq(schema.searches.id, s.id));
  const m = await matchJobs(userId);
  const feedText = !feed ? "no Feed key" : "error" in feed ? `Feed: ${feed.error}` : `Feed: ${feed.fetched} jobs (${feed.newJobs} new)`;
  await log(userId, actor, "search.ran", `${s.name}: company boards ${boards.boards} read (${boards.newJobs} new jobs), ${feedText}; ${m.matched} to check, ${m.skipped} skipped by rules`, { entityType: "search", entityId: s.id, data: { boards, feed } });
  return { boards, feed, matched: m.matched, skipped: m.skipped };
}

/** How many jobs a search finds: the Feed's count + sample (free) when there's a key, else what the free boards already hold. */
export async function previewSearch(userId: string, searchId: string) {
  const s = await ownSearch(userId, searchId);
  if (await feedKey()) { const r = await fetchFeed(s, { limit: 10, preview: true }); return { source: "the Feed", available: r.available, sample: r.sample }; }
  const since = new Date(Date.now() - s.maxAgeDays * 864e5);
  const recent = await db.select().from(schema.jobs).where(and(gte(schema.jobs.firstSeenAt, since), isNull(schema.jobs.closedAt))).orderBy(desc(schema.jobs.postedAt)).limit(5000);
  const hits = recent.filter((j) => matchesSearch(j, s));
  return { source: "free company boards read so far", available: hits.length, sample: hits.slice(0, 15).map((j) => `${j.title} · ${j.companyName} · ${j.location ?? ""}`) };
}

/* ---------- Single application ---------- */

async function ownApp(userId: string, id: string) {
  const [a] = await db.select().from(schema.applications).where(and(eq(schema.applications.id, id), eq(schema.applications.userId, userId)));
  if (!a) throw new Error("Application not found");
  return a;
}

export async function prepareNow(actor: Actor, userId: string, applicationId: string, tailoring?: Tailoring | null) {
  await ownApp(userId, applicationId);
  const r = await prepareApplication(applicationId, { tailoring });
  await log(userId, actor, "application.prepare_requested", tailoring ? "CV tailored by the agent" : "Materials rebuilt", { applicationId });
  return r;
}

/**
 * "Send now": with the app's own AI the worker applies on its next tick (within a minute); in agent mode it is listed
 * first in the agent's brief (toSend). The cap still applies; auto-apply not needed.
 */
export async function queueApply(actor: Actor, userId: string, applicationId: string) {
  const a = await ownApp(userId, applicationId);
  if (["applied", "acknowledged", "assessment", "interview", "offer", "hired"].includes(a.status)) throw new Error("Already applied");
  return setStatus(actor, userId, applicationId, a.resumeDocId ? "ready" : "queued", "sending next (asked by you)", { forced: true });
}

/* ---------- The tick ---------- */

/** Run every due step for one user. Returns what happened (for the worker log). */
export async function tickUser(u: User, opts: { applyEnabled?: boolean } = {}) {
  const out: Record<string, unknown> = {};
  const s = await getSettings(u.id);
  const every = Math.max(1, s.searchEveryHours);
  // 1. Sources: free company boards that are due, then the Feed for each active search that is due.
  const active = await db.select().from(schema.searches).where(and(eq(schema.searches.userId, u.id), eq(schema.searches.active, true)));
  if (active.length) {
    // Boards keep only jobs matching the searches' titles, so a new (or changed) search needs every board read again.
    const fresh = active.some((x) => !x.lastRunAt);
    const b = await refreshBoards(fresh ? { everyHours: every, limit: 1000, force: true } : { everyHours: every, limit: 40 }).catch((e) => ({ error: String((e as Error).message).slice(0, 160) }));
    if ("error" in b || b.boards) out.boards = b;
    const due = active.filter((x) => !x.lastRunAt || x.lastRunAt < new Date(Date.now() - every * 3600_000));
    for (const srch of due.slice(0, 2)) {
      if (await feedKey()) {
        try { const r = await fetchFeed(srch); out[`feed:${srch.name}`] = { fetched: r.fetched, newJobs: r.newJobs }; }
        catch (e) { out[`feed:${srch.name}`] = String((e as Error).message).slice(0, 160); }
      }
      await db.update(schema.searches).set({ lastRunAt: new Date() }).where(eq(schema.searches.id, srch.id));
    }
  }

  // 2. Match catalogue jobs to the user's searches (rules only).
  const m = await matchJobs(u.id);
  if (m.matched || m.skipped) out.matched = m;
  out.closed = await closeStale(u.id);

  // No base CV yet: nothing to judge fit against or send. Keep collecting jobs, ask once.
  if (!(await baseResume(u.id))) {
    await ensureTask("system", u.id, { kind: "todo", title: "Add your CV (Searches → a search → Base CV)", description: "Jobs are being collected. Fit checks, tailored CVs and applications start once a search has its base CV.", priority: 1 });
    return out;
  }

  // Agent mode: the rest (fit, tailoring, forms) is done by the agent in its sessions; `brief` lists it.
  if (!aiEnabled()) return out;

  // 3. AI fit check (forced ones first, a batch per tick).
  const toScore = await db.select({ id: schema.applications.id }).from(schema.applications)
    .where(and(eq(schema.applications.userId, u.id), eq(schema.applications.status, "new"))).orderBy(desc(schema.applications.forced), asc(schema.applications.createdAt)).limit(10);
  let scored = 0;
  for (const a of toScore) { try { await scoreApplication(a.id); scored++; } catch (e) { console.error("score", a.id, e); } }
  if (scored) out.scored = scored;

  // 4. Materials for what will be sent: forced always; the rest only when auto-apply is on (saves AI cost).
  const toPrep = await db.select({ id: schema.applications.id }).from(schema.applications).leftJoin(schema.searches, eq(schema.searches.id, schema.applications.searchId))
    .where(and(eq(schema.applications.userId, u.id), eq(schema.applications.status, "queued"), s.autoApply ? sql`true` : eq(schema.applications.forced, true)))
    .orderBy(desc(schema.applications.forced), asc(schema.searches.priority), desc(schema.applications.score)).limit(3);
  for (const a of toPrep) {
    try { await prepareApplication(a.id); out.prepared = ((out.prepared as number) ?? 0) + 1; }
    catch (e) { await setStatus("system", u.id, a.id, "failed", `could not prepare the CV: ${String((e as Error).message).slice(0, 120)}`); }
  }

  // 5. Apply (one per tick at most).
  if (opts.applyEnabled !== false) out.apply = await maybeApply(u.id);
  return out;
}

/** Companies the user always reviews first (Settings): never sent without their own "Send now". */
export async function needsReview(userId: string, company: string) {
  const s = await getSettings(userId);
  const c = normCompany(company);
  return s.reviewCompanies.some((r) => normCompany(r) && (c === normCompany(r) || c.startsWith(normCompany(r))));
}

async function maybeApply(userId: string) {
  const s = await getSettings(userId);
  const { hour } = localNow(await userTz(userId));
  const { appliedToday, cap } = await dailyStats(userId);
  if (cap != null && appliedToday >= cap) return "daily cap reached";
  const base = and(eq(schema.applications.userId, userId), eq(schema.applications.status, "ready"));
  // User-forced ("Send now") ones go at once, any hour. The rest: auto-apply on, inside the window, spaced out.
  let [next] = await db.select().from(schema.applications).where(and(base, eq(schema.applications.forced, true))).orderBy(asc(schema.applications.statusAt)).limit(1);
  if (!next) {
    if (!s.autoApply) return null;
    if (hour < s.applyFrom || hour >= s.applyTo) return "outside sending hours";
    const windowMin = Math.max(60, (s.applyTo - s.applyFrom) * 60);
    const gapMin = cap ? Math.max(MIN_APPLY_GAP_MIN, Math.floor(windowMin / cap) - 2) : MIN_APPLY_GAP_MIN;
    const [last] = await db.select({ at: schema.applications.appliedAt }).from(schema.applications).where(and(eq(schema.applications.userId, userId), eq(schema.applications.method, "form"))).orderBy(sql`${schema.applications.appliedAt} desc nulls last`).limit(1);
    if (last?.at && Date.now() - last.at.getTime() < gapMin * 60_000) return `spacing (${gapMin} min between applications)`;
    const candidates = await db.select({ a: schema.applications, company: schema.jobs.companyName, title: schema.jobs.title }).from(schema.applications)
      .innerJoin(schema.jobs, eq(schema.jobs.id, schema.applications.jobId)).leftJoin(schema.searches, eq(schema.searches.id, schema.applications.searchId))
      .where(and(base, sql`${schema.applications.attempts} < 3`)).orderBy(asc(schema.searches.priority), desc(schema.applications.score)).limit(20);
    for (const c of candidates) {
      if (await needsReview(userId, c.company)) {
        await ensureTask("system", userId, { kind: "review", priority: 1, title: `Review before sending: ${c.title} at ${c.company}`, description: "This company is on your \"always review\" list. Check the CV and answers, then press Send now.", applicationId: c.a.id });
        continue;
      }
      next = c.a;
      break;
    }
  }
  if (!next) return null;
  // Last check: posting still open?
  const [j] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, next.jobId));

  // Too old by now (it can age while waiting)? Only the user's own "Send now" overrides the search's "posted within".
  if (!next.forced && j) {
    const [srch] = next.searchId ? await db.select().from(schema.searches).where(eq(schema.searches.id, next.searchId)) : [];
    const old = (await import("./matching")).tooOld(j, srch ?? null);
    if (old) { await setStatus("system", userId, next.id, "skipped", old); return "too old"; }
  }
  const open = j?.applyUrl ? await isPostingOpen(j.applyUrl) : null;
  if (open === false) {
    await db.update(schema.jobs).set({ closedAt: new Date() }).where(eq(schema.jobs.id, j.id));
    await setStatus("system", userId, next.id, "closed", "the job closed before we applied");
    return "job closed";
  }
  const { applyToApplication } = await import("@/lib/apply/engine");
  const r = await applyToApplication(next.id, { actor: "system" });
  await db.update(schema.applications).set({ forced: false }).where(eq(schema.applications.id, next.id));
  return `${j?.title} at ${j?.companyName}: ${r.outcome} (${r.detail.slice(0, 100)})`;
}

/** Daily: postings we still plan to apply to that have closed on the board. */
export async function checkOpenPostings(userId: string) {
  const rows = await db.select({ jobId: schema.jobs.id, url: schema.jobs.applyUrl }).from(schema.applications).innerJoin(schema.jobs, eq(schema.jobs.id, schema.applications.jobId))
    .where(and(eq(schema.applications.userId, userId), inArray(schema.applications.status, ["queued", "ready", "manual", "needs_info"]), isNull(schema.jobs.closedAt))).limit(60);
  let closed = 0;
  for (const r of rows) if (r.url && (await isPostingOpen(r.url)) === false) { await db.update(schema.jobs).set({ closedAt: new Date() }).where(eq(schema.jobs.id, r.jobId)); closed++; }
  if (closed) await closeStale(userId);
  return closed;
}
