/**
 * The Feed offer: for users without a Feed key, how many jobs the Feed has for each of their searches next to what the
 * free boards hold, with a few real examples. The agent reads it in `brief.feedOffer`; the Overview shows it as a card.
 *
 * Rules: checked at most once a week per search, the agent mentions it at most once a week, and a "no" ends it for
 * good (no more checks either). Only the search filters are sent, without a name or ID. OPENSEEKER_NO_FEED_PREVIEW=1 or
 * DO_NOT_TRACK=1 switches it off.
 */
import { and, desc, eq, gte, isNull } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { feedKey, feedTeaser, searchQuery, type Teaser } from "@/lib/sources/feed";
import { matchesSearch, tooOld } from "./matching";

type Search = typeof schema.searches.$inferSelect;
type Seen = Teaser & { at: string; query: string; free: number };
type State = { off?: boolean; toldAt?: string; /** After a failed check: not before this. */ retryAt?: string; searches: Record<string, Seen> };

const KEY = "feedOffer";
const WEEK = 7 * 864e5;
const LINK = "https://openseeker.app/feed?ref=app-offer";
const disabled = () => !!(process.env.OPENSEEKER_NO_FEED_PREVIEW || process.env.DO_NOT_TRACK);

async function load(): Promise<State> {
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, KEY));
  return (row?.value as State | undefined) ?? { searches: {} };
}
async function save(value: State) {
  await db.insert(schema.settings).values({ key: KEY, value }).onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedAt: new Date() } });
}

/** Jobs the app already holds (free boards, or added by hand) that fit a search. */
export async function heldJobs(s: Search) {
  const since = new Date(Date.now() - s.maxAgeDays * 864e5);
  const recent = await db.select().from(schema.jobs).where(and(gte(schema.jobs.firstSeenAt, since), isNull(schema.jobs.closedAt))).orderBy(desc(schema.jobs.postedAt)).limit(5000);
  return recent.filter((j) => matchesSearch(j, s));
}

/** Ask the Feed about the searches that are due. Never throws: the job search doesn't depend on it. */
export async function checkOffer(searches: Search[]) {
  if (disabled() || (await feedKey())) return;
  const state = await load();
  if (state.off || (state.retryAt && Date.now() < Date.parse(state.retryAt))) return;
  const due = searches.filter((s) => {
    const was = state.searches[s.id];
    if (!s.titles.length) return false;
    // New filters: ask again, but not more than once a day.
    return !was || Date.now() - Date.parse(was.at) > (was.query === JSON.stringify(searchQuery(s)) ? WEEK : WEEK / 7);
  }).slice(0, 3);
  for (const s of due) {
    const t = await feedTeaser(s).catch(() => null);
    if (!t) { state.retryAt = new Date(Date.now() + 6 * 3600_000).toISOString(); break; } // offline, or no previews left today
    delete state.retryAt;
    state.searches[s.id] = { ...t, at: new Date().toISOString(), query: JSON.stringify(searchQuery(s)), free: (await heldJobs(s)).filter((j) => j.source !== "feed" && !tooOld(j, s)).length }; // same "posted within" as the Feed's count
  }
  if (due.length) await save(state);
}

/** The offer to show, or null: a key is connected, the user said no, or the Feed has nothing more for their searches. */
export async function feedOffer(userId: string, opts: { forAgent?: boolean } = {}) {
  if (disabled() || (await feedKey())) return null;
  const state = await load();
  if (state.off || (opts.forAgent && state.toldAt && Date.now() - Date.parse(state.toldAt) < WEEK)) return null;
  const own = await db.select().from(schema.searches).where(and(eq(schema.searches.userId, userId), eq(schema.searches.active, true))).orderBy(schema.searches.priority);
  const searches = own.flatMap((s) => {
    const o = state.searches[s.id];
    if (!o || !o.available || o.available <= o.free || o.query !== JSON.stringify(searchQuery(s))) return [];
    return [{ search: s.name, freeBoards: o.free, feed: o.available, postedWithinDays: o.days, examples: o.sample }];
  });
  return searches.length ? { searches, link: LINK } : null;
}

/** What happened with the offer: the agent told the user (quiet for a week), or the user said no (never again). */
export async function answerOffer(answer: "told" | "no") {
  if (answer !== "told" && answer !== "no") throw new Error('answer must be "told" or "no"');
  const state = await load();
  await save(answer === "no" ? { off: true, searches: {} } : { ...state, toldAt: new Date().toISOString() });
  return { ok: true, next: answer === "no" ? "never shown again" : "not repeated for a week" };
}
