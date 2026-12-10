/**
 * Fit check: does this job suit this person? Score 0-100 + reasons. Below the user's min score → skipped (with the
 * reason shown, and "Apply anyway" available).
 * Done by the app itself when ANTHROPIC_API_KEY is set (scoreApplication), otherwise by the agent: it reads
 * `do fitBrief {id}` (the same instructions and material) and hands its verdict in with `do recordFit`.
 */
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db/client";
import { MODEL_FAST, structured } from "@/lib/ai";
import { money } from "@/lib/format";
import { candidateContext, englishFor, getProfile, getSettings } from "./profile";
import { log } from "./log";

const FitSchema = z.object({
  score: z.number().int().min(0).max(100).describe("How well the person fits this job, 0-100"),
  recommend: z.enum(["apply", "skip"]),
  summary: z.string().describe("One or two plain sentences: why it fits or not"),
  matched: z.array(z.string()).describe("Requirements of the job the person clearly meets, with the evidence in a few words"),
  missing: z.array(z.string()).describe("Requirements the person does not show"),
  redFlags: z.array(z.string()).describe("Deal-breakers or things to check: e.g. needs security clearance, visa sponsorship not offered, mostly a different job, far too senior/junior, salary below floor. Empty if none."),
  salaryOk: z.boolean().nullable().describe("null when the job gives no salary"),
  seniorityOk: z.boolean().nullable(),
});

// The bar is "could they credibly do this job and is it the kind of work they want", not "is it a perfect match".
const SYSTEM = (english: string) => `You help one person find a job. For each job, judge whether it is worth applying, from the person's real experience (the facts and resume below) and what they are looking for (the search). This person applies broadly: a wasted application costs little, a missed good job costs more. Apply when they could credibly do the job and it is the kind of work they want, even if nice-to-haves, a sector or a specific tool are missing.
Rules:
- "Must involve" tools are satisfied when the job mentions them at all, including as an option ("Python or R", "Python desirable").
- Salary: only a salary the job actually states can count against it, and only if it is clearly below the search's floor. "Salary not given" is never a reason to skip or lower the score; the person's own expectation is not a floor.
- Being overqualified or more senior than the role is not a reason to skip (note it in redFlags at most).
- Skip only when the job is mainly a different kind of work (e.g. data engineering, data science, CRM admin, sales), or needs something they clearly cannot have (an active security clearance, a licence, a specific degree, sponsorship they'd need), or the location/hours plainly cannot work (on-site far away, another country's working hours).
Never assume skills the resume does not show. Score: 80+ strong fit, 60-79 reasonable, 40-59 stretch, below 40 poor. Write briefly, in ${english}.`;

export type FitResult = z.infer<typeof FitSchema>;
export const FIT_FIELDS = "{id, score 0-100, recommend: apply|skip, summary, matched[], missing[], redFlags[], salaryOk: bool|null, seniorityOk: bool|null}";

async function material(applicationId: string) {
  const [a] = await db.select().from(schema.applications).where(eq(schema.applications.id, applicationId));
  if (!a) throw new Error("Application not found");
  const [j] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, a.jobId));
  const [s] = a.searchId ? await db.select().from(schema.searches).where(eq(schema.searches.id, a.searchId)) : [];
  const p = await getProfile(a.userId);
  const search = s ? [
    `Search: ${s.name}`, s.notes ? `What they want: ${s.notes}` : "", s.workplace.length ? `Workplace: ${s.workplace.join(" or ")}` : "",
    s.minSalary ? `Salary floor: ${money(s.minSalary, s.country)} a year` : "", s.minDayRate ? `Day-rate floor: ${money(s.minDayRate, s.country)}` : "",
    s.mustMention.length ? `Must involve: ${s.mustMention.join(" or ")}` : "",
  ].filter(Boolean).join("\n") : "Search: (added by hand)";
  const job = [
    `Title: ${j.title}`, `Company: ${j.companyName}`, `Location: ${j.location ?? "?"} (${j.workplace ?? "?"})`,
    a.commuteMin ? `Commute from home: about ${a.commuteMin} min` : "",
    j.salaryText || j.salaryMin ? `Salary: ${j.salaryText ?? `${j.salaryMin ?? "?"}-${j.salaryMax ?? "?"} ${j.salaryCurrency ?? ""}`}` : "Salary: not given",
    j.employment.length ? `Employment: ${j.employment.join(", ")}` : "", j.seniority ? `Seniority: ${j.seniority}` : "",
    `Description:\n${(j.description ?? "(no description)").slice(0, 14000)}`,
  ].filter(Boolean).join("\n");
  return { a, j, s, system: SYSTEM(englishFor(p.country)), candidate: await candidateContext(a.userId, a.searchId), user: `<search>\n${search}\n</search>\n\n<job>\n${job}\n</job>` };
}

/** Everything needed to judge fit, for the agent (agent mode). */
export async function fitBrief(applicationId: string) {
  const m = await material(applicationId);
  return { applicationId, instructions: m.system, candidate: m.candidate, searchAndJob: m.user, answerWith: `do recordFit ${FIT_FIELDS}`, jobUrl: m.j.applyUrl ?? m.j.url };
}

/** Store a fit verdict (from the app's AI or the agent) and move the application on: queued or skipped. */
export async function recordFit(actor: string, applicationId: string, out: FitResult) {
  const parsed = FitSchema.safeParse(out);
  if (!parsed.success) throw new Error(`Fit result is incomplete: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}. Expected ${FIT_FIELDS}`);
  out = parsed.data;
  const [a] = await db.select().from(schema.applications).where(eq(schema.applications.id, applicationId));
  if (!a) throw new Error("Application not found");
  const [j] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, a.jobId));
  const [s] = a.searchId ? await db.select().from(schema.searches).where(eq(schema.searches.id, a.searchId)) : [];
  const settings = await getSettings(a.userId);
  const min = s?.minScore ?? settings.minScore; // per-search minimum, else the Settings one
  const go = out.recommend === "apply" && out.score >= min;
  const reason = go ? null : out.score < min ? `fit ${out.score}/100 (minimum for this search is ${min}): ${out.summary}` : `not recommended: ${out.summary}`;
  const next = a.forced || go ? "queued" : "skipped";
  await db.update(schema.applications).set({
    score: out.score, fit: { summary: out.summary, matched: out.matched, missing: out.missing, redFlags: out.redFlags, salaryOk: out.salaryOk, seniorityOk: out.seniorityOk, recommend: out.recommend },
    // Only a job still waiting for its check changes status (re-scoring a sent application keeps its status).
    ...(["new", "skipped", "queued"].includes(a.status) ? { status: next, statusReason: a.forced ? null : reason, statusAt: new Date() } : {}),
  }).where(eq(schema.applications.id, a.id));
  await log(a.userId, actor, "job.scored", `${j.title} at ${j.companyName}: fit ${out.score}/100, ${next === "queued" ? "good fit" : "skipped"}`, { entityType: "application", entityId: a.id, applicationId: a.id, why: out.summary });
  return { status: next, score: out.score, reason };
}

/** The app's own fit check (ANTHROPIC_API_KEY set). */
export async function scoreApplication(applicationId: string) {
  const m = await material(applicationId);
  const out = await structured({ schema: FitSchema, system: m.system, model: MODEL_FAST(), effort: "low", maxTokens: 4000, cachedContext: m.candidate, user: m.user });
  if (!out) {
    await db.update(schema.applications).set({ status: "skipped", statusReason: "the AI could not assess this job: check it yourself", statusAt: new Date() }).where(eq(schema.applications.id, m.a.id));
    return null;
  }
  await recordFit("system", applicationId, out);
  return out;
}
