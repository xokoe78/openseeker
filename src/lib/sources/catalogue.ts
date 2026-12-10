/** The shared job catalogue: one row per job and per company, whatever source it came from and however many users want it. */
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { detectPlatform } from "./platform";

export type JobInput = {
  source: string; externalId: string; title: string; description?: string | null;
  company: { name: string; domain?: string | null; website?: string | null; linkedinUrl?: string | null; logoUrl?: string | null; industry?: string | null; headcount?: number | null; description?: string | null; isAgency?: boolean };
  location?: string | null; latitude?: number | null; longitude?: number | null; workplace?: string | null; employment?: string[];
  seniority?: string | null; salaryMin?: number | null; salaryMax?: number | null; salaryCurrency?: string | null; salaryText?: string | null;
  url?: string | null; applyUrl?: string | null; easyApply?: boolean | null; skills?: string[]; postedAt?: Date | null; raw?: unknown;
};

export async function upsertCompany(c: JobInput["company"]) {
  const domain = c.domain?.toLowerCase().replace(/^www\./, "") ?? null;
  if (domain) {
    const [have] = await db.select().from(schema.companies).where(eq(schema.companies.domain, domain));
    if (have) {
      if (c.isAgency && !have.isAgency) await db.update(schema.companies).set({ isAgency: true }).where(eq(schema.companies.id, have.id));
      return have;
    }
  } else {
    const [have] = await db.select().from(schema.companies).where(and(eq(schema.companies.name, c.name), isNull(schema.companies.domain)));
    if (have) return have;
  }
  const [row] = await db.insert(schema.companies).values({
    name: c.name, domain, website: c.website ?? null, linkedinUrl: c.linkedinUrl ?? null, logoUrl: c.logoUrl ?? null,
    industry: c.industry ?? null, headcount: c.headcount ?? null, description: c.description?.slice(0, 1500) ?? null, isAgency: !!c.isAgency,
  }).onConflictDoNothing().returning();
  if (row) return row;
  const [again] = await db.select().from(schema.companies).where(eq(schema.companies.domain, domain!));
  return again;
}

/** Insert a job (or refresh it). Returns the row and whether it is new. */
export async function upsertJob(j: JobInput) {
  const [have] = await db.select().from(schema.jobs).where(and(eq(schema.jobs.source, j.source), eq(schema.jobs.externalId, j.externalId)));
  if (have) return { job: have, isNew: false };
  const co = await upsertCompany(j.company);
  const applyUrl = j.applyUrl ?? null;
  const [row] = await db.insert(schema.jobs).values({
    source: j.source, externalId: j.externalId, companyId: co?.id ?? null, companyName: j.company.name, title: j.title,
    description: j.description ?? null, location: j.location ?? null, latitude: j.latitude ?? null, longitude: j.longitude ?? null,
    workplace: j.workplace ?? null, employment: j.employment ?? [], seniority: j.seniority ?? null,
    salaryMin: j.salaryMin != null ? Math.round(j.salaryMin) : null, salaryMax: j.salaryMax != null ? Math.round(j.salaryMax) : null,
    salaryCurrency: j.salaryCurrency ?? null, salaryText: j.salaryText ?? null, url: j.url ?? null, applyUrl,
    platform: detectPlatform(applyUrl ?? j.url), easyApply: j.easyApply ?? null, skills: (j.skills ?? []).slice(0, 20),
    postedAt: j.postedAt ?? null, raw: j.raw ?? null,
  }).onConflictDoNothing().returning();
  if (row) return { job: row, isNew: true };
  const [again] = await db.select().from(schema.jobs).where(and(eq(schema.jobs.source, j.source), eq(schema.jobs.externalId, j.externalId)));
  return { job: again, isNew: false };
}
