/**
 * Materials for one application: a tailored resume (PDF) and, when needed, a cover letter (text + PDF).
 *
 * The honesty guard is structural, not just a prompt: the AI only returns a new summary, an ORDER of the base skills,
 * and rewordings of existing bullets (each tied to the base bullet it rewrites). Employers, titles, dates, education
 * and certifications are copied from the base resume by code. A reworded bullet that introduces a number not in the
 * original bullet is dropped and the original kept. So a tailored CV can never claim a job, date, degree or skill the
 * person didn't give us.
 *
 * The tailoring comes from the app's AI (ANTHROPIC_API_KEY) or from the agent: `do tailorBrief {id}` gives it the
 * instructions and indexed roles, `do prepare {id, tailoring}` hands the result in (same guard applies).
 */
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db/client";
import type { ResumeData } from "@/db/schema";
import { MODEL, structured } from "@/lib/ai";
import { htmlToPdf } from "@/lib/browser";
import { coverLetterHtml, formatPhone, resumePdf as renderResume } from "@/lib/render";
import { aiEnabled } from "@/lib/ai";
import { baseResume, candidateContext, englishFor, getProfile, getSettings } from "./profile";
import { log } from "./log";

const Tailor = z.object({
  summary: z.string().describe("Short profile aimed at this job: 2-3 sentences, at most 50 words, plain text, only facts from the resume. Same tone and length as the base profile."),
  skillOrder: z.array(z.object({ group: z.string(), items: z.array(z.string()) })).describe("The base skill groups and items, reordered so the most relevant come first. Only items that exist in the base resume."),
  experience: z.array(z.object({
    index: z.number().int().describe("Index of the role in the base resume (0 = first listed)"),
    bullets: z.array(z.object({ from: z.number().int().describe("Index of the base bullet this rewrites"), text: z.string() })).describe("This role's bullets, most relevant first; reword lightly to use the job's language where TRUE (about the same length as the original, plain text, no bold or markdown); may drop weak bullets for older roles"),
  })),
});

// Never a full cover letter (they read as generated): only a short note for a form field that requires one,
// 2-3 plain sentences, no greeting, no sign-off.
const Letter = z.object({ body: z.string().describe("2-3 plain sentences, at most 70 words, one paragraph. No greeting, no sign-off, no name.") });

const RULES = (english: string) => `Never add facts. Every claim must come from the candidate's resume, facts or saved answers. Do not invent numbers, tools, employers, titles, dates, qualifications or results. You may reorder, select and reword lightly to mirror the job's vocabulary when the underlying fact is the same (e.g. "SQL reporting" for "wrote reports in SQL"). ${english}. Write "10+ years" or "over 10 years", never "over 10+ years". No markdown or bold. No clichés ("I am writing to express", "passionate", "dynamic", "synergy"), no em dashes.`;

const nums = (s: string) => new Set(s.match(/\d+(?:[.,]\d+)?%?/g) ?? []);

export function applyTailoring(base: ResumeData, t: z.infer<typeof Tailor>): ResumeData {
  const baseItems = new Map(base.skills.flatMap((g) => g.items.map((i) => [i.toLowerCase(), i] as const)));
  const used = new Set<string>();
  const skills = t.skillOrder.map((g) => ({ group: g.group, items: g.items.map((i) => baseItems.get(i.toLowerCase())).filter((i): i is string => !!i && !used.has(i) && !!used.add(i)) })).filter((g) => g.items.length);
  const rest = base.skills.flatMap((g) => g.items).filter((i) => !used.has(i));
  if (rest.length) skills.push({ group: "Other", items: rest });
  const experience = base.experience.map((e, idx) => {
    const tt = t.experience.find((x) => x.index === idx);
    if (!tt || !tt.bullets.length) return e;
    const bullets = tt.bullets.map((b) => {
      const orig = e.bullets[b.from];
      if (orig == null) return null;
      const extra = [...nums(b.text)].filter((n) => !nums(orig).has(n));
      return extra.length ? orig : b.text;
    }).filter((b): b is string => !!b);
    return { ...e, bullets: bullets.length ? [...new Set(bullets)] : e.bullets };
  });
  // The profile stays short: an over-long summary is replaced by the base one.
  const summary = t.summary && t.summary.split(/\s+/).length <= 60 ? t.summary.replace(/\*\*/g, "") : base.summary;
  // The headline is the user's own, set per search on the base CV: never rewritten per job.
  return { ...base, summary, skills, experience };
}

async function saveDoc(userId: string, applicationId: string, kind: string, filename: string, data: Buffer, text?: string) {
  await db.delete(schema.documents).where(and(eq(schema.documents.applicationId, applicationId), eq(schema.documents.kind, kind)));
  const [d] = await db.insert(schema.documents).values({ userId, applicationId, kind, filename, mimeType: "application/pdf", size: data.length, data, textContent: text ?? null }).returning({ id: schema.documents.id });
  return d.id;
}

/**
 * Contact line always from the profile (the user's current details win over the old CV header).
 * Links: the profile's, plus any other link on the base CV, one per site.
 */
export function withContact(resume: ResumeData, p: Awaited<ReturnType<typeof getProfile>>): ResumeData {
  const name = [p.firstName, p.lastName].filter(Boolean).join(" ") || resume.name;
  const site = (u: string) => u.replace(/^https?:\/\/(www\.|uk\.)?/i, "").split("/")[0].toLowerCase();
  const links: string[] = [];
  for (const l of [p.linkedinUrl, p.githubUrl, p.portfolioUrl, ...(resume.links ?? [])]) if (l && !links.some((x) => site(x) === site(l))) links.push(l);
  return { ...resume, name, email: p.email ?? resume.email, phone: formatPhone(p.phone) ?? resume.phone, location: [p.city, p.country === "United Kingdom" ? "UK" : p.country === "United States" ? "USA" : p.country].filter(Boolean).join(", ") || resume.location, links };
}

const fileSafe = (s: string) => s.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40);

export type Tailoring = z.infer<typeof Tailor>;
export const TAILOR_FIELDS = "{summary, skillOrder: [{group, items[]}], experience: [{index, bullets: [{from, text}]}]}";

const indexedRoles = (r: ResumeData) => r.experience.map((e, i) => `[${i}] ${e.title} — ${e.company}\n${e.bullets.map((b, k) => `  (${k}) ${b}`).join("\n")}`).join("\n");
const jobText = (j: typeof schema.jobs.$inferSelect) => `Title: ${j.title}\nCompany: ${j.companyName}\nLocation: ${j.location ?? ""}\nDescription:\n${(j.description ?? "").slice(0, 14000)}`;

/** Everything the agent needs to tailor the CV for one job (agent mode). */
export async function tailorBrief(applicationId: string) {
  const [a] = await db.select().from(schema.applications).where(eq(schema.applications.id, applicationId));
  if (!a) throw new Error("Application not found");
  const [j] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, a.jobId));
  const base = await baseResume(a.userId, a.searchId);
  if (!base) throw new Error("Add a base CV to the search first");
  const english = englishFor((await getProfile(a.userId)).country);
  return {
    applicationId, instructions: `You tailor a CV to one job. ${RULES(english)} Return the base roles by index, each bullet tied to the base bullet it rewrites (from = its index). Code copies employers, titles, dates and education from the base CV and drops any reworded bullet that adds a number.`,
    job: jobText(j), baseRolesWithIndexes: indexedRoles(base), baseSkills: base.skills.map((x) => `${x.group}: ${x.items.join(", ")}`).join("\n"), baseSummary: base.summary ?? "",
    answerWith: `do prepare {"id":"${applicationId}","tailoring":${TAILOR_FIELDS}}`,
  };
}

/**
 * Build the materials and mark the application ready. `letter` forces a cover letter whatever the setting.
 * `tailoring` comes from the agent; without it the app tailors with its own AI if it has a key, else uses the base CV.
 */
export async function prepareApplication(applicationId: string, opts: { letter?: boolean; tailoring?: Tailoring | null } = {}) {
  const [a] = await db.select().from(schema.applications).where(eq(schema.applications.id, applicationId));
  if (!a) throw new Error("Application not found");
  const [j] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, a.jobId));
  // Base CV = the search's own (each search can have its own version of the CV).
  const p = { ...(await getProfile(a.userId)), resume: await baseResume(a.userId, a.searchId) };
  const settings = await getSettings(a.userId);
  if (!p.resume) throw new Error("Add a base CV to the search first (Searches → the search → Base CV)");
  const ctx = await candidateContext(a.userId, a.searchId);
  const job = jobText(j);
  const english = englishFor(p.country);
  const name = [p.firstName, p.lastName].filter(Boolean).join(" ") || p.resume.name;

  let resume = p.resume;
  if (opts.tailoring) {
    const parsed = Tailor.safeParse(opts.tailoring);
    if (!parsed.success) throw new Error(`Tailoring is incomplete: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}. Expected ${TAILOR_FIELDS}`);
    resume = applyTailoring(p.resume, parsed.data);
  } else if (settings.tailorResume && aiEnabled()) {
    const t = await structured({
      schema: Tailor, model: MODEL(), effort: "medium",
      system: `You tailor a CV to one job. ${RULES(english)}`, cachedContext: ctx,
      user: `<job>\n${job}\n</job>\n\n<base_roles_with_indexes>\n${indexedRoles(p.resume)}\n</base_roles_with_indexes>\n\n<base_skills>\n${p.resume.skills.map((s) => `${s.group}: ${s.items.join(", ")}`).join("\n")}\n</base_skills>`,
    });
    if (t) resume = applyTailoring(p.resume, t);
  }
  resume = withContact(resume, p);
  const { pdf: resumePdf } = await renderResume(resume); // never more than 2 pages
  const resumeDocId = await saveDoc(a.userId, a.id, "resume", `${fileSafe(name)}_CV.pdf`, resumePdf);

  let coverLetter: string | null = a.coverLetter, coverLetterDocId: string | null = a.coverLetterDocId;
  // A short note only when a form requires one (opts.letter) and the app has its own AI; the agent writes its own.
  if (opts.letter && settings.coverLetter !== "never" && aiEnabled()) {
    // The company name must appear exactly as written (a misspelt employer name is the worst error here).
    const short = j.companyName.replace(/[®™]/g, "").replace(/\s*\b(ltd|limited|plc|llp|inc)\.?$/i, "").trim();
    const spelled = (body: string) => companySpeltRight(body, short);
    const misspelt = (body: string) => body.toLowerCase().includes(short.slice(0, 4).toLowerCase()) && !spelled(body);
    let l: { body: string } | null = null;
    for (let attempt = 0; attempt < 2 && (!l || misspelt(l.body)); attempt++) l = await structured({
      schema: Letter, model: MODEL(), effort: "medium",
      system: `A job application form requires a cover letter or motivation. Write a short note instead of a letter: 2-3 plain sentences (at most 70 words), first person, the way a busy senior consultant would type it into a form. Say which experience fits the role, with one concrete example. No greeting, no sign-off, no flattery of the company, no "I am excited", nothing that sounds generated. ${RULES(english)}`,
      cachedContext: ctx, user: `<job>\n${job}\n</job>\nThe company is called exactly "${short}": if you name it, spell it exactly like that.`,
    });
    if (l && misspelt(l.body)) { await log(a.userId, "system", "application.letter_rejected", `Note for ${j.companyName} misspelt the company name: not used`, { applicationId: a.id }); l = null; }
    if (l) {
      coverLetter = l.body;
      const pdf = await htmlToPdf(coverLetterHtml({ name, contact: [p.email, formatPhone(p.phone), p.city].filter(Boolean).join(" · "), company: j.companyName, title: j.title, body: l.body, date: new Intl.DateTimeFormat(english === "British English" ? "en-GB" : "en-US", { day: "numeric", month: "long", year: "numeric" }).format(new Date()) }));
      coverLetterDocId = await saveDoc(a.userId, a.id, "cover_letter", `${fileSafe(name)}_Cover_Letter_${fileSafe(j.companyName)}.pdf`, pdf, l.body);
    }
  }
  await db.update(schema.applications).set({ resumeDocId, coverLetter, coverLetterDocId, status: ["queued", "new", "failed", "needs_info", "manual"].includes(a.status) ? (a.status === "manual" ? "manual" : "ready") : a.status, statusAt: new Date() }).where(eq(schema.applications.id, a.id));
  const tailored = !!opts.tailoring || (settings.tailorResume && aiEnabled());
  await log(a.userId, "system", "application.prepared", `Materials ready for ${j.title} at ${j.companyName}: ${tailored ? "tailored" : "base"} CV${coverLetter ? " + cover letter" : ""}`, { entityType: "application", entityId: a.id, applicationId: a.id });
  return { resumeDocId, coverLetterDocId, coverLetter };
}

/** A cover letter on demand (a form asks for one): text only, cached on the application. */
export async function ensureCoverLetter(applicationId: string) {
  const [a] = await db.select().from(schema.applications).where(eq(schema.applications.id, applicationId));
  if (a?.coverLetter) return a.coverLetter;
  return (await prepareApplication(applicationId, { letter: true })).coverLetter;
}

/**
 * The letter names the company exactly, and no near-miss of it appears ("Everyway" for "Everway"): every word that
 * starts like the company name must be the company name itself (possessive allowed).
 */
export function companySpeltRight(body: string, company: string) {
  if (!body.includes(company)) return false;
  const first = company.split(/\s+/)[0];
  if (first.length < 4) return true;
  const stem = first.slice(0, 4).toLowerCase();
  const words = body.match(/[A-Za-z][\w&'’-]*/g) ?? [];
  return words.every((w) => !w.toLowerCase().startsWith(stem) || w.replace(/['’]s$/, "") === first);
}
