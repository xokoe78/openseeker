import { AsyncLocalStorage } from "node:async_hooks";
import { and, desc, eq, gte, ilike, like, lte, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db/client";

export type Actor = string; // "user:<id>" | "agent" | "system"

/** Context of the action being run: every log() inside picks up the reasoning (`why`) and where it came from. */
type Ctx = { why?: string; source?: string; n: number };
const ctx = new AsyncLocalStorage<Ctx>();

export async function runLogged<T>(c: { why?: string; source?: string }, fn: () => Promise<T>): Promise<{ result: T; logged: number }> {
  const state: Ctx = { ...c, n: 0 };
  const result = await ctx.run(state, fn);
  return { result, logged: state.n };
}

export async function log(
  userId: string | null,
  actor: Actor,
  verb: string,
  summary: string,
  ref: { entityType?: string; entityId?: string; applicationId?: string | null; data?: unknown; why?: string | null } = {},
) {
  const c = ctx.getStore();
  if (c) c.n++;
  await db.insert(schema.activities).values({
    userId, actor, verb, summary,
    entityType: ref.entityType, entityId: ref.entityId, applicationId: ref.applicationId ?? null,
    data: ref.data ?? null, why: ref.why ?? c?.why ?? null, source: c?.source ?? null,
  });
}

export function actorLabel(actor: string) {
  if (actor === "agent") return "Agent";
  if (actor === "system") return "Auto";
  return "You";
}

export function logWhere(userId: string, f: { q?: string; actor?: string; verb?: string; applicationId?: string; from?: Date; to?: Date }) {
  const A = schema.activities;
  const words = (f.q ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 8);
  const conds: (SQL | undefined)[] = [or(eq(A.userId, userId), sql`${A.userId} is null`)];
  for (const w of words) {
    const p = `%${w.replace(/[%_\\]/g, "\\$&")}%`;
    conds.push(or(ilike(A.summary, p), ilike(A.why, p), ilike(A.verb, p), sql`${A.data}::text ilike ${p}`));
  }
  if (f.actor === "agent") conds.push(eq(A.actor, "agent"));
  else if (f.actor === "you") conds.push(like(A.actor, "user:%"));
  else if (f.actor === "auto") conds.push(eq(A.actor, "system"));
  if (f.verb) conds.push(like(A.verb, `${f.verb}%`));
  if (f.applicationId) conds.push(eq(A.applicationId, f.applicationId));
  if (f.from) conds.push(gte(A.createdAt, f.from));
  if (f.to) conds.push(lte(A.createdAt, f.to));
  return and(...conds);
}

export async function searchLog(userId: string, f: Parameters<typeof logWhere>[1] & { limit?: number }) {
  const A = schema.activities;
  return db.select().from(A).where(logWhere(userId, f)).orderBy(desc(A.createdAt)).limit(Math.min(500, f.limit ?? 50));
}
