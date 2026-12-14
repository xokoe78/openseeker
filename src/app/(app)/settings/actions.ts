"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { updateSettings } from "@/lib/services/profile";
import { log } from "@/lib/services/log";
import { setFeedKey } from "@/lib/sources/feed";
import { addBoard } from "@/lib/sources/boards";
import { bool, list, me, num, str } from "../_lib";

type State = { ok: boolean; message: string } | null;
const clamp = (n: number | null, lo: number, hi: number, d: number) => Math.min(hi, Math.max(lo, n ?? d));
const validTz = (tz: string | null) => { if (!tz) return null; try { new Intl.DateTimeFormat("en", { timeZone: tz }); return tz; } catch { return null; } };

export async function saveAutomation(f: FormData) {
  const { uid, actor } = await me();
  const from = clamp(num(f, "applyFrom"), 0, 23, 8), to = clamp(num(f, "applyTo"), 1, 24, 20);
  await updateSettings(actor, uid, {
    autoApply: bool(f, "autoApply"),
    dailyCap: num(f, "dailyCap") == null ? null : clamp(num(f, "dailyCap"), 1, 1000, 10), // empty = no limit
    companyCooldownDays: clamp(num(f, "companyCooldownDays"), 0, 365, 30),
    minScore: clamp(num(f, "minScore"), 0, 100, 60),
    applyFrom: Math.min(from, to - 1), applyTo: Math.max(to, from + 1),
    timezone: validTz(str(f, "timezone")),
    searchEveryHours: clamp(num(f, "searchEveryHours"), 1, 48, 6),
    reviewCompanies: list(f, "reviewCompanies"),
    coverLetter: ["always", "when_asked", "never"].includes(str(f, "coverLetter") ?? "") ? str(f, "coverLetter")! : "when_asked",
    tailorResume: bool(f, "tailorResume"), agenciesOk: bool(f, "agenciesOk"),
  });
  revalidatePath("/", "layout");
  redirect("/settings?saved=applying");
}

export async function saveEmail(f: FormData) {
  const { uid, actor } = await me();
  await updateSettings(actor, uid, { emailLabel: str(f, "emailLabel") ?? "Job Applications", emailArchive: bool(f, "emailArchive"), keepImportantInInbox: bool(f, "keepImportantInInbox") });
  revalidatePath("/settings");
  redirect("/settings?saved=email#email");
}

export async function saveFeedKey(prev: State, f: FormData): Promise<State> {
  const { uid, actor } = await me();
  try {
    const key = f.get("remove") ? null : str(f, "key");
    if (!key && !f.get("remove")) return { ok: false, message: "Paste your key first." };
    const r = await setFeedKey(key);
    await log(uid, actor, "feed.key", key ? "OpenSeeker Feed key added" : "OpenSeeker Feed disconnected");
    revalidatePath("/", "layout");
    return { ok: true, message: key ? `Added.${"left" in r && r.left != null ? ` You have ${r.left.toLocaleString("en-US")} jobs left.` : ""}` : "Disconnected: free company boards only." };
  } catch (e) { return { ok: false, message: e instanceof Error ? e.message : String(e) }; }
}

export async function addCompanyBoard(prev: State, f: FormData): Promise<State> {
  const { uid, actor } = await me();
  try {
    const b = await addBoard({ url: str(f, "url") ?? undefined, companyName: str(f, "companyName") ?? undefined });
    await log(uid, actor, "board.added", `Company board added: ${b.companyName} (${b.platform}, ${b.openJobs} open jobs)`);
    revalidatePath("/settings");
    return { ok: true, message: `${b.companyName}: ${b.openJobs} open jobs, read from now on.` };
  } catch (e) { return { ok: false, message: e instanceof Error ? e.message : String(e) }; }
}

export async function saveName(f: FormData) {
  const { u, actor } = await me();
  const name = str(f, "name"), email = str(f, "email")?.toLowerCase();
  const set: Partial<typeof schema.users.$inferInsert> = {};
  if (name) set.name = name;
  if (email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) set.email = email;
  if (Object.keys(set).length) { await db.update(schema.users).set(set).where(eq(schema.users.id, u.id)); await log(u.id, actor, "account.updated", "Account updated"); }
  revalidatePath("/", "layout");
}
