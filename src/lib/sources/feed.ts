/**
 * The OpenSeeker Feed (optional, paid pass): live jobs from LinkedIn, Indeed, recruiters and company career sites,
 * de-duplicated, ready to match. The key comes from https://openseeker.app/feed and is stored on this computer
 * (settings "feed", never printed). Without a key the app runs on the free company boards only (boards.ts).
 *
 * API (see docs/feed-api.md):
 *   POST {FEED_URL}/v1/search  { search, limit, preview? }  → { jobs: FeedJob[], available, usage }
 *   GET  {FEED_URL}/v1/status                               → { plan, expiresAt, used, limit }
 * Jobs already sent to this key are never sent (or counted) twice.
 */
import { eq } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { upsertJob, type JobInput } from "./catalogue";
import { learnBoard } from "./boards";

type Search = typeof schema.searches.$inferSelect;
export type FeedJob = Omit<JobInput, "source" | "postedAt"> & { postedAt?: string | null };
export type FeedUsage = { plan?: string; expiresAt?: string | null; used?: number; limit?: number | null };

const FEED_URL = () => (process.env.OPENSEEKER_FEED_URL ?? "https://openseeker.app/api/feed").replace(/\/$/, "");
const KEY = "feed";

export async function feedKey(): Promise<string | null> {
  if (process.env.OPENSEEKER_FEED_KEY) return process.env.OPENSEEKER_FEED_KEY;
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, KEY));
  return (row?.value as { key?: string } | undefined)?.key ?? null;
}

/** Save (or clear) the key, after checking it with the Feed. Returns the pass status, never the key. */
export async function setFeedKey(key: string | null) {
  if (!key) { await db.delete(schema.settings).where(eq(schema.settings.key, KEY)); return { connected: false }; }
  const status = await feedStatus(key.trim());
  if (!status.ok) throw new Error(status.unreachable ? `Not saved: ${status.error}.` : `The Feed refused this key: ${status.error}.`);
  const value = { key: key.trim(), status: status.usage, checkedAt: new Date().toISOString() };
  await db.insert(schema.settings).values({ key: KEY, value }).onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedAt: new Date() } });
  return { connected: true, ...status.usage };
}

export async function feedStatus(key?: string | null): Promise<{ ok: boolean; usage?: FeedUsage; error?: string; unreachable?: boolean }> {
  const k = key ?? (await feedKey());
  if (!k) return { ok: false, error: "no key" };
  try {
    const r = await fetch(`${FEED_URL()}/v1/status`, { headers: { authorization: `Bearer ${k}` }, signal: AbortSignal.timeout(15_000) });
    if (!r.ok) return { ok: false, error: r.status === 401 ? "invalid or expired key" : `HTTP ${r.status}` };
    return { ok: true, usage: (await r.json()) as FeedUsage };
  } catch { return { ok: false, unreachable: true, error: `couldn't reach ${new URL(FEED_URL()).host} (check your internet connection)` }; }
}

const searchQuery = (s: Search) => ({
  titles: s.titles, excludeTitles: s.excludeTitles, mustMention: s.mustMention, excludeMentions: s.excludeMentions,
  workplace: s.workplace, country: s.country, locations: s.locations, employment: s.employment, maxAgeDays: s.maxAgeDays,
});

/** New jobs for one search from the Feed. `preview`: count + a sample, nothing saved or counted. */
export async function fetchFeed(s: Search, opts: { limit?: number; preview?: boolean } = {}) {
  const key = await feedKey();
  if (!key) throw new Error("No Feed key: the free company boards are used instead (get a pass at https://openseeker.app/feed)");
  const r = await fetch(`${FEED_URL()}/v1/search`, {
    method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, signal: AbortSignal.timeout(60_000),
    body: JSON.stringify({ search: searchQuery(s), limit: Math.max(1, opts.limit ?? s.perRun), preview: !!opts.preview }),
  });
  if (r.status === 401 || r.status === 402) throw new Error("The Feed pass has expired or the key is invalid: renew at https://openseeker.app/feed (free boards keep working)");
  if (!r.ok) throw new Error(`Feed: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  const d = (await r.json()) as { jobs: FeedJob[]; available?: number | null; usage?: FeedUsage };
  if (opts.preview) return { available: d.available ?? null, fetched: d.jobs.length, newJobs: 0, sample: d.jobs.slice(0, 15).map((j) => `${j.title} · ${j.company.name} · ${j.location ?? ""}`), usage: d.usage };
  let newJobs = 0;
  for (const j of d.jobs) {
    if ((await upsertJob({ ...j, source: "feed", postedAt: j.postedAt ? new Date(j.postedAt) : null })).isNew) newJobs++;
    await learnBoard(j.applyUrl, j.company.name);
  }
  return { available: d.available ?? null, fetched: d.jobs.length, newJobs, sample: [] as string[], usage: d.usage };
}
