/**
 * Key numbers per search (Overview bars, Searches cards). One definition, so every page shows the same numbers.
 * Counted from application STATUS (not appliedAt), so a job counts once, in the stage it is in now.
 */
import { and, eq, gte, sql } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { SENT } from "@/lib/constants";

export const STAGES = {
  toApply: ["new", "queued", "ready", "applying", "manual", "needs_info", "failed"],
  sent: SENT,
  responses: ["assessment", "interview", "offer", "hired", "rejected"],
  interviews: ["interview", "offer", "hired"],
  skipped: ["skipped", "closed"],
} as const;

export type SearchStats = { searchId: string | null; found: number; toApply: number; sent: number; sentWeek: number; responses: number; interviews: number; skipped: number };

const inList = (list: readonly string[]) => sql.join(list.map((s) => sql`${s}`), sql`, `);
const n = (list: readonly string[]) => sql<number>`(count(*) filter (where ${schema.applications.status} in (${inList(list)})))::int`;

export async function searchStats(userId: string): Promise<Map<string | null, SearchStats>> {
  const weekAgo = new Date(Date.now() - 7 * 864e5);
  const rows = await db.select({
    searchId: schema.applications.searchId,
    found: sql<number>`count(*)::int`,
    toApply: n(STAGES.toApply), sent: n(STAGES.sent), responses: n(STAGES.responses), interviews: n(STAGES.interviews), skipped: n(STAGES.skipped),
    sentWeek: sql<number>`(count(*) filter (where ${schema.applications.status} in (${inList(STAGES.sent)}) and ${schema.applications.appliedAt} >= ${weekAgo.toISOString()}::timestamptz))::int`,
  }).from(schema.applications).where(eq(schema.applications.userId, userId)).groupBy(schema.applications.searchId);
  return new Map(rows.map((r) => [r.searchId, r]));
}

/** Sent today per search (local day), for the Overview filter. */
export async function sentSince(userId: string, since: Date, searchId?: string) {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.applications)
    .where(and(eq(schema.applications.userId, userId), gte(schema.applications.appliedAt, since), searchId ? eq(schema.applications.searchId, searchId) : undefined));
  return r?.n ?? 0;
}
