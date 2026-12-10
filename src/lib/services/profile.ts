/** The user's profile, settings and documents, plus the text the AI sees about them. */
import { and, asc, desc, eq, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db/client";
import type { ResumeData } from "@/db/schema";
import { aiEnabled, structured } from "@/lib/ai";
import { systemTz } from "@/lib/time";
import { log, type Actor } from "./log";

export type Profile = typeof schema.profiles.$inferSelect;
export type UserSettings = typeof schema.userSettings.$inferSelect;

export async function getProfile(userId: string): Promise<Profile> {
  const [p] = await db.select().from(schema.profiles).where(eq(schema.profiles.userId, userId));
  if (p) return p;
  const [row] = await db.insert(schema.profiles).values({ userId }).onConflictDoNothing().returning();
  return row ?? (await db.select().from(schema.profiles).where(eq(schema.profiles.userId, userId)))[0];
}

export async function getSettings(userId: string): Promise<UserSettings> {
  const [s] = await db.select().from(schema.userSettings).where(eq(schema.userSettings.userId, userId));
  if (s) return s;
  const [row] = await db.insert(schema.userSettings).values({ userId }).onConflictDoNothing().returning();
  return row ?? (await db.select().from(schema.userSettings).where(eq(schema.userSettings.userId, userId)))[0];
}

export async function updateProfile(actor: Actor, userId: string, patch: Partial<Profile>) {
  await getProfile(userId);
  const { userId: _u, ...rest } = patch; void _u;
  await db.update(schema.profiles).set({ ...rest, updatedAt: new Date() }).where(eq(schema.profiles.userId, userId));
  await log(userId, actor, "profile.updated", `Profile updated: ${Object.keys(rest).join(", ")}`);
}

export async function updateSettings(actor: Actor, userId: string, patch: Partial<UserSettings>) {
  await getSettings(userId);
  const { userId: _u, ...rest } = patch; void _u;
  await db.update(schema.userSettings).set({ ...rest, updatedAt: new Date() }).where(eq(schema.userSettings.userId, userId));
  await log(userId, actor, "settings.updated", `Settings updated: ${Object.keys(rest).join(", ")}`);
}

/** The user's timezone (Settings), else this computer's. */
export async function userTz(userId: string) {
  return (await getSettings(userId)).timezone || systemTz();
}

/** British or American English for everything written in the user's name, from the profile country. */
export function englishFor(country?: string | null) {
  return /united kingdom|^uk$|^gb$|great britain|england|scotland|wales|ireland|australia|new zealand|india|south africa|singapore/i.test(country ?? "") ? "British English" : "American English";
}

export async function answeredQuestions(userId: string) {
  return db.select({ q: schema.answers.question, a: schema.answers.answer }).from(schema.answers)
    .where(and(eq(schema.answers.userId, userId), isNotNull(schema.answers.answer)));
}

export function resumeText(r: ResumeData | null | undefined) {
  if (!r) return "(no resume yet)";
  const L: string[] = [r.name, r.headline ?? "", [r.email, r.phone, r.location, ...(r.links ?? [])].filter(Boolean).join(" · "), ""];
  if (r.summary) L.push("SUMMARY", r.summary, "");
  L.push("EXPERIENCE");
  for (const e of r.experience) { L.push(`${e.title} — ${e.company}${e.location ? `, ${e.location}` : ""} (${e.start} – ${e.end})`); for (const b of e.bullets) L.push(`- ${b}`); }
  L.push("", "EDUCATION");
  for (const e of r.education) L.push(`${e.qualification}, ${e.institution}${e.end ? ` (${e.end})` : ""}${e.details ? `: ${e.details}` : ""}`);
  L.push("", "SKILLS", ...r.skills.map((s) => `${s.group}: ${s.items.join(", ")}`));
  if (r.certifications?.length) L.push("", "CERTIFICATIONS", ...r.certifications);
  if (r.projects?.length) { L.push("", "PROJECTS"); for (const p of r.projects) L.push(`${p.name}: ${p.description}`, ...(p.bullets ?? []).map((b) => `- ${b}`)); }
  if (r.languages?.length) L.push("", "LANGUAGES", r.languages.join(", "));
  return L.join("\n");
}

/**
 * The base CV for a search: each search can have its own version of the CV (e.g. one for analyst roles, one for
 * consulting roles). A job with no search (added by hand) uses the top-priority search's; the profile's CV is the
 * last fallback.
 */
export async function baseResume(userId: string, searchId?: string | null): Promise<ResumeData | null> {
  if (searchId) {
    const [s] = await db.select({ resume: schema.searches.resume }).from(schema.searches).where(and(eq(schema.searches.id, searchId), eq(schema.searches.userId, userId)));
    if (s?.resume) return s.resume;
  }
  const [top] = await db.select({ resume: schema.searches.resume }).from(schema.searches)
    .where(and(eq(schema.searches.userId, userId), isNotNull(schema.searches.resume))).orderBy(desc(schema.searches.active), asc(schema.searches.priority)).limit(1);
  if (top?.resume) return top.resume;
  return (await getProfile(userId)).resume;
}

/** Everything the AI may say about the person (the ONLY source of facts for forms, CVs and letters). `searchId`: use that search's base CV. */
export async function candidateContext(userId: string, searchId?: string | null) {
  const p = { ...(await getProfile(userId)), resume: await baseResume(userId, searchId) };
  const qa = await answeredQuestions(userId);
  const facts = [
    `Name: ${[p.firstName, p.lastName].filter(Boolean).join(" ")}`, `Email: ${p.email ?? ""}`, `Phone: ${p.phone ?? ""}`,
    `Location: ${[p.city, p.postcode, p.country].filter(Boolean).join(", ")}`, `LinkedIn: ${p.linkedinUrl ?? ""}`, `GitHub: ${p.githubUrl ?? ""}`, `Portfolio: ${p.portfolioUrl ?? ""}`,
    `Right to work${p.country ? ` in ${p.country}` : ""}: ${p.rightToWork ?? "unknown"}`, `Needs visa sponsorship: ${p.needsSponsorship == null ? "unknown" : p.needsSponsorship ? "yes" : "no"}`,
    `Notice period: ${p.noticePeriod ?? "unknown"}`, `Available from: ${p.availableFrom ?? "unknown"}`,
    `Salary expectation: ${p.salaryExpectation ?? "unknown"}`, `Day rate (contracts): ${p.dayRate ?? "unknown"}`,
    `Open to: ${[p.permanentOk && "permanent", p.contractOk && "contract", p.tempOk && "temporary"].filter(Boolean).join(", ")}`,
  ].join("\n");
  return [
    "<candidate_facts>", facts, "</candidate_facts>",
    "<resume>", resumeText(p.resume), "</resume>",
    p.extraFacts ? `<extra_facts>\n${p.extraFacts}\n</extra_facts>` : "",
    qa.length ? `<saved_answers>\n${qa.map((x) => `Q: ${x.q}\nA: ${x.a}`).join("\n")}\n</saved_answers>` : "",
  ].filter(Boolean).join("\n");
}

/* ---------- Resume upload → structured resume ---------- */

const Resume = z.object({
  name: z.string(), headline: z.string().optional(), email: z.string().optional(), phone: z.string().optional(), location: z.string().optional(),
  links: z.array(z.string()).optional(), summary: z.string().optional(),
  experience: z.array(z.object({ title: z.string(), company: z.string(), location: z.string().optional(), start: z.string(), end: z.string(), bullets: z.array(z.string()) })),
  education: z.array(z.object({ qualification: z.string(), institution: z.string(), start: z.string().optional(), end: z.string().optional(), details: z.string().optional() })),
  skills: z.array(z.object({ group: z.string(), items: z.array(z.string()) })),
  certifications: z.array(z.string()).optional(),
  projects: z.array(z.object({ name: z.string(), description: z.string(), bullets: z.array(z.string()).optional() })).optional(),
  languages: z.array(z.string()).optional(),
});

export async function parseResume(text: string): Promise<ResumeData | null> {
  return structured({
    schema: Resume,
    system: "You convert a CV into structured data. Copy the person's own words: do not rewrite, improve, merge or invent anything. Keep every role, bullet, date, qualification and skill exactly as written. Dates as written (e.g. 'Jan 2022', 'Present'). Group skills the way the CV does, or into sensible groups if it lists them flat.",
    user: `<cv>\n${text}\n</cv>`,
    effort: "low",
  });
}

export async function extractText(buf: Buffer, mime: string, filename: string) {
  try {
    if (mime === "application/pdf" || filename.toLowerCase().endsWith(".pdf")) {
      const { extractText: pdf, getDocumentProxy } = await import("unpdf");
      const doc = await getDocumentProxy(new Uint8Array(buf));
      const { text } = await pdf(doc, { mergePages: true });
      return text as string;
    }
    if (filename.toLowerCase().endsWith(".docx")) {
      const mammoth = await import("mammoth");
      return (await mammoth.extractRawText({ buffer: buf })).value;
    }
    if (mime.startsWith("text/") || filename.toLowerCase().endsWith(".txt") || filename.toLowerCase().endsWith(".md")) return buf.toString("utf8");
  } catch (e) {
    console.error("extractText failed", e);
  }
  return null;
}

/** Upload a base CV for one search: stored, read, structured. The structured version is what gets tailored for that search's jobs. */
export async function uploadResume(actor: Actor, userId: string, file: { filename: string; mimeType: string; data: Buffer }, searchId?: string) {
  const text = await extractText(file.data, file.mimeType, file.filename);
  const [doc] = await db.insert(schema.documents).values({ userId, kind: "resume_upload", filename: file.filename, mimeType: file.mimeType, size: file.data.length, data: file.data, textContent: text }).returning({ id: schema.documents.id });
  let resume: ResumeData | null = null;
  if (text && aiEnabled()) resume = await parseResume(text).catch((e) => { console.error("parseResume", e); return null; });
  // No AI key: the agent structures the CV (it reads the text with `show documents <id>`, then `do saveSearch {id, resume}`).
  if (text && !resume) {
    const { ensureTask } = await import("./records");
    await ensureTask(actor, userId, { assignee: "agent", kind: "todo", priority: 1, title: `Turn the uploaded CV "${file.filename}" into the base CV${searchId ? " of its search" : ""}`,
      description: `Read it with: show documents ${doc.id} (textContent). Copy the person's own words into the base CV structure, invent nothing, then save it with do saveSearch {"id":"${searchId ?? "<search id>"}","resume":{…}}.` });
  }
  if (searchId && resume) await db.update(schema.searches).set({ resume }).where(and(eq(schema.searches.id, searchId), eq(schema.searches.userId, userId)));
  else if (!searchId) await updateProfile(actor, userId, { resumeDocId: doc.id, ...(resume ? { resume } : {}) });
  // Fill empty profile fields from the CV (never overwrite what the user typed).
  const p = await getProfile(userId);
  if (resume) {
    const [first, ...rest] = resume.name.split(/\s+/);
    const fill: Partial<Profile> = {};
    if (!p.firstName && first) fill.firstName = first;
    if (!p.lastName && rest.length) fill.lastName = rest.join(" ");
    if (!p.phone && resume.phone) fill.phone = resume.phone;
    if (!p.headline && resume.headline) fill.headline = resume.headline;
    const li = resume.links?.find((l) => /linkedin\.com/i.test(l));
    if (!p.linkedinUrl && li) fill.linkedinUrl = li;
    const gh = resume.links?.find((l) => /github\.com/i.test(l));
    if (!p.githubUrl && gh) fill.githubUrl = gh;
    if (Object.keys(fill).length) await db.update(schema.profiles).set(fill).where(eq(schema.profiles.userId, userId));
  }
  await log(userId, actor, "resume.uploaded", `Base resume uploaded: ${file.filename}${resume ? " (read and structured)" : text ? (aiEnabled() ? " (text read; structuring failed)" : " (text read; your agent turns it into the base CV)") : " (could not read the text)"}`, { entityType: "document", entityId: doc.id });
  return { documentId: doc.id, parsed: !!resume, text: !!text };
}
