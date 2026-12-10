"use server";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { countryName } from "@/lib/constants";
import { setupAccount } from "@/lib/services/account";
import { updateProfile, updateSettings, uploadResume } from "@/lib/services/profile";
import { blockCompany, saveSearch } from "@/lib/services/records";

const str = (f: FormData, k: string) => { const v = f.get(k); return typeof v === "string" && v.trim() ? v.trim() : null; };
const num = (f: FormData, k: string) => { const v = str(f, k); if (!v) return null; const n = Number(v.replace(/[^\d.]/g, "")); return Number.isFinite(n) && n > 0 ? Math.round(n) : null; };
const lines = (f: FormData, k: string) => (str(f, k) ?? "").split(/[\n,]/).map((s) => s.trim()).filter(Boolean);

export type OnboardState = { error: string } | null;

/** The whole onboarding in one go: account, profile, settings, the first search (with its base CV), blocklist. */
export async function finish(_prev: OnboardState, f: FormData): Promise<OnboardState> {
  const email = str(f, "email"), first = str(f, "firstName"), last = str(f, "lastName");
  const titles = lines(f, "titles");
  if (!email || !first) return { error: "Your first name and email are needed." };
  if (!titles.length) return { error: "Add at least one job title you're looking for." };
  const file = f.get("cv");
  const hasCv = file instanceof File && file.size > 0;
  if (hasCv && file.size > 10 * 1024 * 1024) return { error: "The CV file is over 10 MB." };

  const u = await setupAccount({ email, firstName: first, lastName: last ?? undefined });
  const actor = `user:${u.id}`;
  const homeCode = (str(f, "country") ?? "US").toUpperCase();
  await updateProfile(actor, u.id, {
    firstName: first, lastName: last, email: email.toLowerCase(), phone: str(f, "phone"), city: str(f, "city"), postcode: str(f, "postcode"),
    country: countryName(homeCode), linkedinUrl: str(f, "linkedinUrl"), rightToWork: str(f, "rightToWork"),
    needsSponsorship: str(f, "needsSponsorship") == null ? null : str(f, "needsSponsorship") === "yes",
    noticePeriod: str(f, "noticePeriod"), salaryExpectation: str(f, "salaryExpectation"),
    permanentOk: f.get("permanentOk") === "on", contractOk: f.get("contractOk") === "on",
  });
  const cap = num(f, "dailyCap");
  await updateSettings(actor, u.id, { dailyCap: cap, autoApply: f.get("autoApply") === "on", reviewCompanies: lines(f, "reviewCompanies") });

  const workplace = ["remote", "hybrid", "on_site"].filter((w) => f.get(`wp_${w}`) === "on");
  const employment = [f.get("permanentOk") === "on" ? "full_time" : null, f.get("contractOk") === "on" ? "contract" : null].filter((x): x is string => !!x);
  const [existing] = await db.select({ id: schema.searches.id }).from(schema.searches).where(eq(schema.searches.userId, u.id)).limit(1);
  const search = await saveSearch(actor, u.id, existing?.id ?? null, {
    name: str(f, "searchName") ?? titles.slice(0, 2).join(" / "), priority: 1, active: true,
    titles: titles.map((t) => t.toLowerCase()), excludeTitles: lines(f, "excludeTitles").map((t) => t.toLowerCase()), mustMention: lines(f, "mustMention"),
    workplace: workplace.length ? workplace : ["remote", "hybrid", "on_site"], country: (str(f, "jobCountry") ?? homeCode).toUpperCase(),
    maxCommuteMin: num(f, "maxCommuteMin"), minSalary: num(f, "minSalary"), minDayRate: num(f, "minDayRate"),
    employment: employment.length === 2 ? [] : employment, maxAgeDays: 30, notes: str(f, "notes"),
  });
  for (const name of lines(f, "blocklist")) await blockCompany(actor, u.id, { name, reason: "added at onboarding" });
  if (hasCv) await uploadResume(actor, u.id, { filename: file.name, mimeType: file.type || "application/octet-stream", data: Buffer.from(await file.arrayBuffer()) }, search.id);
  redirect("/?welcome=1");
}
