/**
 * Matching: which catalogue jobs belong to which of a user's searches, then the cheap rule checks (no AI) that can
 * skip a job before anything is spent on it: blocklist, agencies, duplicates, company cooldown, salary, commute.
 * Every skip keeps its reason (shown on the job), so the user can see and overrule it ("Apply anyway").
 */
import { and, desc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { SENT } from "@/lib/constants";
import { currencyOf, money } from "@/lib/format";
import { sameTitle } from "@/lib/sources/platform";
import { commuteMinutes } from "./commute";
import { log } from "./log";

type Job = typeof schema.jobs.$inferSelect;
type Search = typeof schema.searches.$inferSelect;

const words = (s: string) => s.toLowerCase().split(/\s+/).filter(Boolean);
/** A title line matches when the job title contains all its words ("data analyst" matches "Senior Data Analyst"). */
export const titleHas = (title: string, entry: string) => { const t = title.toLowerCase(); return words(entry).every((w) => t.includes(w)); };
const mentions = (text: string, phrase: string) => new RegExp(`(^|[^a-z0-9])${phrase.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`, "i").test(text);

export function matchesSearch(j: Job, s: Search) {
  if (s.titles.length && !s.titles.some((e) => titleHas(j.title, e))) return false;
  if (s.excludeTitles.some((e) => titleHas(j.title, e))) return false;
  const text = `${j.title}\n${j.description ?? ""}`;
  if (s.mustMention.length && !s.mustMention.some((m) => mentions(text, m))) return false;
  if (s.excludeMentions.some((m) => mentions(text, m))) return false;
  if (s.workplace.length && j.workplace && !s.workplace.includes(j.workplace)) return false;
  if (j.workplace !== "remote" && s.locations.length && !s.locations.some((p) => new RegExp(p, "i").test(j.location ?? ""))) return false;
  if (s.employment.length) {
    // Contract searches: only jobs tagged contract/temporary or whose text says so (boards often tag contracts as full-time).
    const contractOnly = s.employment.every((e) => e === "contract" || e === "temporary");
    if (contractOnly ? !isContract(j) : j.employment.length && !j.employment.some((e) => s.employment.includes(e))) return false;
  }
  return true;
}

const CONTRACT_TEXT = /\b(inside|outside)\s+ir35\b|\bir35\b|\bday\s*rate\b|\bdaily\s+rate\b|[£$€]\s?\d{3,4}\s*(?:-\s*[£$€]?\s?\d{3,4}\s*)?(?:per\s+day|\/\s*day|p\/?d|a\s+day)\b|\b\d{1,2}[\s-]*months?\s+(?:initial\s+)?contract\b|\binitial\s+(?:\d+[\s-]*months?\s+)?contract\b|\bcontract\s+(?:role|position|length|duration|assignment|opportunity)\b|\(contract\)|\bfixed[\s-]term\s+contract\b|\bfreelance\b/i;
/** Is this job a contract? Tagged contract/temporary, or the title/description says so (IR35, day rate, "6 month contract"). */
export function isContract(j: Pick<Job, "employment" | "title" | "description" | "salaryText">) {
  if (j.employment.some((e) => e === "contract" || e === "temporary")) return true;
  return CONTRACT_TEXT.test(`${j.title}\n${j.salaryText ?? ""}\n${j.description ?? ""}`);
}

export const normCompany = (n: string) => n.toLowerCase().replace(/\b(ltd|limited|plc|llp|inc|group|uk|the)\b|[^a-z0-9]/g, "");

/** Posted longer ago than the search allows ("Posted within (days)")? Returns the reason, or null. */
export function tooOld(j: Pick<Job, "postedAt" | "firstSeenAt">, s: Pick<Search, "maxAgeDays"> | null) {
  const posted = j.postedAt ?? j.firstSeenAt;
  if (!s?.maxAgeDays || !posted) return null;
  const days = Math.floor((Date.now() - posted.getTime()) / 864e5);
  return days > s.maxAgeDays ? `posted ${days} days ago (this search only applies to jobs posted within ${s.maxAgeDays} days)` : null;
}

/** Rule checks. Returns a skip reason, or null to go on to the AI fit check. */
export async function ruleCheck(userId: string, j: Job, s: Search | null, opts: { forced?: boolean; appId?: string } = {}) {
  const [settings] = await db.select().from(schema.userSettings).where(eq(schema.userSettings.userId, userId));
  const [co] = j.companyId ? await db.select().from(schema.companies).where(eq(schema.companies.id, j.companyId)) : [];
  const block = await db.select().from(schema.blocklist).where(eq(schema.blocklist.userId, userId));
  const cn = normCompany(j.companyName);
  const hit = block.find((b) => (b.domain && co?.domain && co.domain.endsWith(b.domain.toLowerCase())) || (normCompany(b.name) && (cn === normCompany(b.name) || cn.startsWith(normCompany(b.name)))));
  if (hit) return `on your blocklist (${hit.name})`; // never overridden, even when forced
  if (j.closedAt) return "the job is closed";
  if (opts.forced) return null;
  // Freshness: the search's "posted within" also applies when sending.
  const age = tooOld(j, s);
  if (age) return age;
  if (settings && !settings.agenciesOk && co?.isAgency) return "recruitment agency (agencies are off in Settings)";
  // Same role already in the pipeline (another source or a repost)
  const mine = await db.select({ id: schema.applications.id, status: schema.applications.status, appliedAt: schema.applications.appliedAt, title: schema.jobs.title, company: schema.jobs.companyName, companyId: schema.jobs.companyId })
    .from(schema.applications).innerJoin(schema.jobs, eq(schema.jobs.id, schema.applications.jobId))
    .where(and(eq(schema.applications.userId, userId), sql`${schema.applications.id} <> ${opts.appId ?? "00000000-0000-0000-0000-000000000000"}`,
      // Same company = same company row, or the same name once punctuation/® is ignored (sources disagree on domains).
      or(j.companyId ? eq(schema.jobs.companyId, j.companyId) : undefined, sql`regexp_replace(lower(${schema.jobs.companyName}), '[^a-z0-9]', '', 'g') = ${j.companyName.toLowerCase().replace(/[^a-z0-9]/g, "")}`)));
  const dup = mine.find((m) => sameTitle(m.title, j.title) && m.status !== "skipped");
  if (dup) return `same role already in your list (${dup.status})`;
  const cooldown = settings?.companyCooldownDays ?? 30;
  const recent = mine.find((m) => SENT.includes(m.status) && m.appliedAt && Date.now() - m.appliedAt.getTime() < cooldown * 864e5);
  if (recent && !co?.isAgency) return `applied to ${j.companyName} in the last ${cooldown} days`;
  // Salary floor (annual, in the search country's currency only: day rates and other currencies go to the fit check)
  const cur = currencyOf(s?.country);
  if (s?.minSalary && j.salaryMax && (j.salaryCurrency ?? cur) === cur && j.salaryMax >= 10_000 && j.salaryMax < s.minSalary) return `salary up to ${money(j.salaryMax, s.country)} (your floor: ${money(s.minSalary, s.country)})`;
  return null;
}

/** Commute check for hybrid / on-site jobs (sets the minutes on the application). */
async function commuteCheck(userId: string, j: Job, s: Search | null) {
  if (j.workplace === "remote" || !s?.maxCommuteMin) return { min: null as number | null, reason: null as string | null };
  const [p] = await db.select({ postcode: schema.profiles.postcode, city: schema.profiles.city, country: schema.profiles.country }).from(schema.profiles).where(eq(schema.profiles.userId, userId));
  if (!p?.postcode && !p?.city) return { min: null, reason: null };
  const min = await commuteMinutes({ postcode: p.postcode, city: p.city, country: p.country }, j);
  return { min, reason: min != null && min > s.maxCommuteMin ? `commute about ${min} min (limit ${s.maxCommuteMin})` : null };
}

/**
 * Put every recent catalogue job that matches one of the user's active searches into their pipeline.
 * Highest-priority search wins when a job matches several.
 */
export async function matchJobs(userId: string, opts: { sinceDays?: number } = {}) {
  const searches = (await db.select().from(schema.searches).where(and(eq(schema.searches.userId, userId), eq(schema.searches.active, true)))).sort((a, b) => a.priority - b.priority);
  if (!searches.length) return { matched: 0, skipped: 0 };
  const since = new Date(Date.now() - (opts.sinceDays ?? 10) * 864e5);
  const have = new Set((await db.select({ jobId: schema.applications.jobId }).from(schema.applications).where(eq(schema.applications.userId, userId))).map((r) => r.jobId));
  const recent = await db.select().from(schema.jobs).where(and(gte(schema.jobs.firstSeenAt, since), isNull(schema.jobs.closedAt))).orderBy(desc(schema.jobs.postedAt));
  let matched = 0, skipped = 0;
  for (const j of recent) {
    if (have.has(j.id)) continue;
    const s = searches.find((x) => matchesSearch(j, x));
    if (!s) continue;
    let reason = await ruleCheck(userId, j, s);
    let commute: number | null = null;
    if (!reason) { const c = await commuteCheck(userId, j, s); reason = c.reason; commute = c.min; }
    const [row] = await db.insert(schema.applications).values({
      userId, jobId: j.id, searchId: s.id, status: reason ? "skipped" : "new", statusReason: reason, commuteMin: commute,
    }).onConflictDoNothing().returning({ id: schema.applications.id });
    if (!row) continue;
    have.add(j.id);
    if (reason) skipped++; else matched++;
  }
  if (matched || skipped) await log(userId, "system", "jobs.matched", `${matched} new job${matched === 1 ? "" : "s"} to check, ${skipped} skipped by your rules`);
  return { matched, skipped };
}

/** Jobs whose posting closed: mark applications that were not sent yet. */
export async function closeStale(userId: string) {
  const open = await db.select({ id: schema.applications.id }).from(schema.applications).innerJoin(schema.jobs, eq(schema.jobs.id, schema.applications.jobId))
    .where(and(eq(schema.applications.userId, userId), inArray(schema.applications.status, ["new", "queued", "ready"]), sql`${schema.jobs.closedAt} is not null`));
  for (const a of open) await db.update(schema.applications).set({ status: "closed", statusReason: "the job closed before we applied", statusAt: new Date() }).where(eq(schema.applications.id, a.id));
  return open.length;
}
