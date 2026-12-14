/**
 * The OpenSeeker Feed (optional, paid pass): live jobs from LinkedIn, Indeed, recruiters and company career sites,
 * de-duplicated, ready to match. Each pack bought at https://openseeker.app/feed has a key, stored on this computer
 * (settings "feed", never printed); several keys add up. Without a key the app runs on the free company boards only (boards.ts).
 *
 * API (see docs/feed-api.md):
 *   POST {FEED_URL}/v1/search  { search, limit, preview? }  → { jobs: FeedJob[], available, usage }
 *   GET  {FEED_URL}/v1/status                               → { plan, expiresAt, used, limit }
 *   POST {FEED_URL}/v1/teaser  { search }  (no key)         → { available, days, sample } for the Feed offer (offer.ts)
 * Jobs already sent to this key are never sent (or counted) twice.
 */
import { eq } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { upsertJob, type JobInput } from "./catalogue";
import { learnBoard } from "./boards";

type Search = typeof schema.searches.$inferSelect;
export type FeedJob = Omit<JobInput, "source" | "postedAt"> & { postedAt?: string | null };
export type FeedUsage = { plan?: string; expiresAt?: string | null; used?: number; limit?: number | null; left?: number; packs?: { plan: string; used: number; limit: number; expiresAt: string }[] };

const FEED_URL = () => (process.env.OPENSEEKER_FEED_URL ?? "https://openseeker.app/api/feed").replace(/\/$/, "");
const KEY = "feed";

type Saved = { keys?: string[]; /** Before several packs were possible. */ key?: string; status?: FeedUsage; checkedAt?: string };
async function saved(): Promise<Saved | null> {
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, KEY));
  return (row?.value as Saved | undefined) ?? null;
}
async function save(value: Saved) {
  await db.insert(schema.settings).values({ key: KEY, value }).onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedAt: new Date() } });
}

/** Every key the user added. The Feed counts their packs as one. */
async function feedKeys(): Promise<string[]> {
  if (process.env.OPENSEEKER_FEED_KEY) return process.env.OPENSEEKER_FEED_KEY.split(",").map((k) => k.trim()).filter(Boolean);
  const v = await saved();
  return v?.keys ?? (v?.key ? [v.key] : []);
}
export const feedKey = async () => (await feedKeys())[0] ?? null;

const auth = (keys: string[]): Record<string, string> => ({ authorization: `Bearer ${keys[0]}`, ...(keys.length > 1 ? { "x-feed-keys": keys.slice(1).join(",") } : {}) });

/** Remember how many jobs are left, for the sidebar and the brief (no request each time). */
async function remember(usage?: FeedUsage) {
  if (usage) await save({ ...(await saved()), status: usage, checkedAt: new Date().toISOString() });
}
/** The last known count, or null without a key. */
export async function feedLeft(): Promise<{ left: number; limit: number } | null> {
  if (!(await feedKey())) return null;
  const u = (await saved())?.status;
  if (u?.limit == null) return null;
  return { left: u.left ?? Math.max(0, u.limit - (u.used ?? 0)), limit: u.limit };
}

/** Add a key (null: remove them all), after checking it with the Feed. Returns the total of all packs, never a key. */
export async function setFeedKey(key: string | null) {
  if (!key) { await db.delete(schema.settings).where(eq(schema.settings.key, KEY)); return { connected: false }; }
  const k = key.trim();
  if (!/^[\w-]{8,100}$/.test(k)) throw new Error("This isn't a Feed key: it starts with osf_ (see the email you got after paying).");
  const one = await feedStatus([k]);
  if (!one.ok) throw new Error(one.unreachable ? `Not saved: ${one.error}.` : `The Feed refused this key: ${one.error}.`);
  const keys = [...new Set([...(await feedKeys()), k])].slice(-20);
  await save({ keys, status: one.usage, checkedAt: new Date().toISOString() });
  const all = keys.length > 1 ? await feedStatus() : one;
  return { connected: true, ...(all.usage ?? one.usage) };
}

export async function feedStatus(only?: string[]): Promise<{ ok: boolean; usage?: FeedUsage; error?: string; unreachable?: boolean }> {
  const keys = only ?? (await feedKeys());
  if (!keys.length) return { ok: false, error: "no key" };
  try {
    const r = await fetch(`${FEED_URL()}/v1/status`, { headers: auth(keys), signal: AbortSignal.timeout(15_000) });
    if (!r.ok) return { ok: false, error: r.status === 401 ? "unknown key" : r.status === 402 ? "expired key" : `HTTP ${r.status}` };
    const usage = (await r.json()) as FeedUsage;
    if (!only) await remember(usage);
    return { ok: true, usage };
  } catch { return { ok: false, unreachable: true, error: `couldn't reach ${new URL(FEED_URL()).host} (check your internet connection)` }; }
}

export const searchQuery = (s: Search) => ({
  titles: s.titles, excludeTitles: s.excludeTitles, mustMention: s.mustMention, excludeMentions: s.excludeMentions,
  workplace: s.workplace, country: s.country, locations: s.locations, employment: s.employment, maxAgeDays: s.maxAgeDays,
});

export type Teaser = { available: number; days: number; sample: { title: string; location?: string | null; workplace?: string | null; salary?: string | null; postedAt?: string | null }[] };

/** Without a key: how many jobs the Feed has for a search, and a few examples (no company names). */
export async function feedTeaser(s: Search): Promise<Teaser> {
  const r = await fetch(`${FEED_URL()}/v1/teaser`, {
    method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(20_000), body: JSON.stringify({ search: searchQuery(s) }),
  });
  if (!r.ok) throw new Error(`Feed preview: HTTP ${r.status}`);
  return (await r.json()) as Teaser;
}

/** New jobs for one search from the Feed. `preview`: count + a sample, nothing saved or counted. */
export async function fetchFeed(s: Search, opts: { limit?: number; preview?: boolean } = {}) {
  const keys = await feedKeys();
  if (!keys.length) throw new Error("No Feed key: the free company boards are used instead (get a pass at https://openseeker.app/feed)");
  const r = await fetch(`${FEED_URL()}/v1/search`, {
    method: "POST", headers: { ...auth(keys), "content-type": "application/json" }, signal: AbortSignal.timeout(60_000),
    body: JSON.stringify({ search: searchQuery(s), limit: Math.max(1, opts.limit ?? s.perRun), preview: !!opts.preview }),
  });
  if (r.status === 401 || r.status === 402) {
    const said = ((await r.json().catch(() => null)) as { error?: string } | null)?.error; // expired, or all its jobs used
    throw new Error(`${said ?? "The Feed pass has expired or the key is invalid: renew at https://openseeker.app/feed"} (free boards keep working)`);
  }
  if (!r.ok) throw new Error(`Feed: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  const d = (await r.json()) as { jobs: FeedJob[]; available?: number | null; usage?: FeedUsage };
  await remember(d.usage);
  if (opts.preview) return { available: d.available ?? null, fetched: d.jobs.length, newJobs: 0, sample: d.jobs.slice(0, 15).map((j) => `${j.title} · ${j.company.name} · ${j.location ?? ""}`), usage: d.usage };
  let newJobs = 0;
  for (const j of d.jobs) {
    if ((await upsertJob({ ...j, source: "feed", postedAt: j.postedAt ? new Date(j.postedAt) : null })).isNew) newJobs++;
    await learnBoard(j.applyUrl, j.company.name);
  }
  return { available: d.available ?? null, fetched: d.jobs.length, newJobs, sample: [] as string[], usage: d.usage };
}
