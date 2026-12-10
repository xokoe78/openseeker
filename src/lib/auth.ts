import "server-only";
import { redirect } from "next/navigation";
import { asc } from "drizzle-orm";
import { db, schema } from "@/db";

/**
 * A local install has one user: the person whose computer this is. No login: the app only listens on this computer
 * (127.0.0.1, see src/proxy.ts). The user is created by onboarding (browser) or `do setup` (the agent).
 */
export async function currentUser() {
  const [u] = await db.select().from(schema.users).orderBy(asc(schema.users.createdAt)).limit(1);
  return u && !u.disabled ? u : null;
}

export async function requireUser() {
  const u = await currentUser();
  if (!u) redirect("/onboarding");
  return u;
}

export type User = typeof schema.users.$inferSelect;
