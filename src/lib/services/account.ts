/** The local account: created once, by onboarding (browser) or by the agent (`do setup`). */
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { getProfile, getSettings } from "./profile";
import { log } from "./log";

export async function localUser() {
  const [u] = await db.select().from(schema.users).orderBy(asc(schema.users.createdAt)).limit(1);
  return u ?? null;
}

/** Create the account (or return it) with the person's name and the email they apply with. */
export async function setupAccount(v: { name?: string; firstName?: string; lastName?: string; email: string }) {
  const email = (v.email ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("A valid email is required (the one the user applies with)");
  const name = (v.name ?? [v.firstName, v.lastName].filter(Boolean).join(" ")).trim() || email.split("@")[0];
  let u = await localUser();
  if (!u) {
    [u] = await db.insert(schema.users).values({ email, name, role: "owner" }).returning();
    await log(u.id, "system", "account.created", `Account created for ${name}`);
  } else if (u.email !== email || u.name !== name) {
    [u] = await db.update(schema.users).set({ email, name }).where(eq(schema.users.id, u.id)).returning();
  }
  const [first, ...rest] = name.split(/\s+/);
  const p = await getProfile(u.id);
  await db.update(schema.profiles).set({ email: p.email ?? email, firstName: p.firstName ?? v.firstName ?? first, lastName: p.lastName ?? v.lastName ?? (rest.join(" ") || null) }).where(eq(schema.profiles.userId, u.id));
  await getSettings(u.id);
  return u;
}
