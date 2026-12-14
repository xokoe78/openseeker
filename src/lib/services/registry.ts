/**
 * Every action the agent can perform, by name, through the CLI (`npm run seeker -- do <name> '<json>'`).
 * Same services as the UI → same log. Each action runs for ONE user (userId).
 *
 * Guardrails enforced here, not just in prompts:
 *  - The agent can't switch auto-apply on, raise or remove the daily cap, or unblock a company: user-only.
 *  - The app's own form filler only sends through queueApply / the worker (cap, blocklist, sending hours, review list).
 */
import type { Actor } from "./log";
import { log, runLogged, searchLog } from "./log";
import * as rec from "./records";
import * as pipe from "./pipeline";
import * as prof from "./profile";
import { matchJobs } from "./matching";
import { fitBrief, recordFit, scoreApplication, FIT_FIELDS } from "./fit";
import { tailorBrief, TAILOR_FIELDS } from "./tailor";
import { exportDocs, formBrief } from "./documents";
import { aiEnabled } from "@/lib/ai";

type A = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Run = (actor: Actor, userId: string, a: A) => Promise<unknown>;
const d = (v: unknown) => (v ? new Date(v as string) : undefined);
const userOnly = (x: Actor, what: string) => { if (!x.startsWith("user:")) throw new Error(`Only the user can ${what}: create a task for them instead.`); };

const searchId = (a: Record<string, unknown>) => { const id = a.id ?? a.searchId; if (typeof id !== "string" || !id) throw new Error("Pass the search id: {\"id\": \"…\"} (list searches)"); return id; };
const needsAi = (what: string) => { if (!aiEnabled()) throw new Error(`${what} needs ANTHROPIC_API_KEY (autopilot). In agent mode, do it yourself: see the brief action for this step.`); };

export const ACTIONS: Record<string, { args: string; run: Run; read?: boolean }> = {
  // Searches + jobs
  runSearch: { args: "{id}  (search id) fetch new jobs now (free company boards + the Feed if connected) and match them", run: (x, u, a) => pipe.runSearchNow(x, u, searchId(a)) },
  previewSearch: { args: "{id}  (search id) how many jobs a search finds + a sample (free)", run: (_x, u, a) => pipe.previewSearch(u, searchId(a)), read: true },
  saveSearch: { args: "{id?, name?, titles?[], excludeTitles?[], mustMention?[], excludeMentions?[], workplace?[] (remote|hybrid|on_site), country? (ISO code, e.g. US, GB), locations?[], maxCommuteMin?, minSalary?, minDayRate?, minScore? (fit minimum; null = Settings), employment?[] (full_time|contract|temporary), maxAgeDays?, perRun?, priority?, active?, notes?, resume? (base CV: {name, headline, summary, experience[{title,company,location,start,end,bullets[]}], education[{qualification,institution,start?,end?,details?}], skills[{group,items[]}], certifications[], projects?, languages?})}", run: (x, u, { id, ...v }) => rec.saveSearch(x, u, id ?? null, v) },
  matchJobs: { args: "{}  match catalogue jobs to the user's searches (rules only, free)", run: (_x, u) => matchJobs(u) },
  addJob: { args: "{url, title, company, description?, location?, workplace?}  a job you found (LinkedIn, a careers page…) → fit check → apply flow", run: (x, u, a) => rec.addJobByUrl(x, u, a as never) },
  addBoard: { args: "{url} or {platform (greenhouse|lever|ashby|workable|smartrecruiters), slug, companyName?}  read this company's public job board for free from now on", run: async (_x, _u, a) => (await import("@/lib/sources/boards")).addBoard(a) },

  // Fit check (agent mode: read fitBrief, judge, recordFit)
  fitBrief: { args: "{id}  instructions + candidate + job for the fit check", run: async (_x, u, a) => { await own(u, a.id); return fitBrief(a.id); }, read: true },
  recordFit: { args: `${FIT_FIELDS}  your fit verdict: the app queues or skips the job`, run: async (x, u, { id, ...v }) => { await own(u, id); return recordFit(x, id, v as never); } },
  scoreJob: { args: "{id}  re-run the fit check with the app's own AI (needs ANTHROPIC_API_KEY)", run: async (_x, u, a) => { needsAi("scoreJob"); await own(u, a.id); return scoreApplication(a.id); } },

  // Materials (agent mode: tailorBrief, then prepare with your tailoring)
  tailorBrief: { args: "{id}  instructions + job + indexed base CV for tailoring", run: async (_x, u, a) => { await own(u, a.id); return tailorBrief(a.id); }, read: true },
  prepare: { args: `{id, tailoring? ${TAILOR_FIELDS}}  build the CV PDF (tailored with yours; without one: the app's AI if it has a key, else the base CV)`, run: (x, u, a) => pipe.prepareNow(x, u, a.id, a.tailoring) },
  exportDocs: { args: "{id}  write the application's CV (and cover letter) to ./output/<Company>/ and return the file paths, to upload in a form", run: (_x, u, a) => exportDocs(u, a.id), read: true },
  formBrief: { args: "{id}  where to apply, the form rules, the candidate's facts and the CV file path, to fill the form yourself", run: (_x, u, a) => formBrief(u, a.id), read: true },

  // Applying
  testFill: { args: "{id}  the app's form filler: open the form and fill it WITHOUT submitting (screenshots saved; needs ANTHROPIC_API_KEY)", run: async (_x, u, a) => { needsAi("testFill"); await own(u, a.id); const { applyToApplication } = await import("@/lib/apply/engine"); return applyToApplication(a.id, { dryRun: true, actor: "agent" }); } },
  sendNow: { args: "{id}  send it next (autopilot: the app fills the form; agent mode: it's listed for you in brief.toSend). Cap + blocklist still apply", run: (x, u, a) => pipe.queueApply(x, u, a.id) },
  applyAnyway: { args: "{id}  override score/cooldown/duplicate skip (never the blocklist)", run: (x, u, a) => rec.forceApply(x, u, a.id) },
  setStatus: { args: "{id, status, reason?, method? (form|manual|email)}  e.g. applied (sent by you or the user), rejected, withdrawn, interview…", run: (x, u, a) => rec.setStatus(x, u, a.id, a.status, a.reason, a.status === "applied" ? { appliedAt: new Date(), method: a.method ?? "manual" } : {}) },
  addNote: { args: "{id, note}", run: (x, u, a) => rec.addNote(x, u, a.id, a.note) },

  // Questions, blocklist, profile
  answerQuestion: { args: "{id, answer}  only with an answer the user gave you (quote them in why)", run: (x, u, a) => rec.answerQuestion(x, u, a.id, a.answer) },
  addAnswer: { args: "{question, answer}  a fact the user told you, reused on every form", run: (x, u, a) => rec.addAnswer(x, u, a.question, a.answer) },
  blockCompany: { args: "{name, domain?, reason?}  never apply there", run: (x, u, a) => rec.blockCompany(x, u, a as never) },
  blockCompanies: { args: "{names: string[]}", run: async (x, u, a) => { for (const n of a.names ?? []) await rec.blockCompany(x, u, { name: n }); return { blocked: (a.names ?? []).length }; } },
  unblockCompany: { args: "{id}  user only", run: async (x, u, a) => { userOnly(x, "remove a company from the blocklist"); return rec.unblockCompany(x, u, a.id); } },
  updateProfile: { args: "{firstName?, lastName?, email?, phone?, city?, postcode?, country?, linkedinUrl?, githubUrl?, portfolioUrl?, headline?, rightToWork?, needsSponsorship?, noticePeriod?, availableFrom?, salaryExpectation?, dayRate?, permanentOk?, contractOk?, tempOk?, extraFacts?}  only facts the user gave you", run: (x, u, a) => prof.updateProfile(x, u, a) },
  updateSettings: { args: "{dailyCap?, minScore?, companyCooldownDays?, applyFrom?, applyTo?, timezone?, searchEveryHours?, reviewCompanies?[], tailorResume?, coverLetter?, emailLabel?, emailArchive?, keepImportantInInbox?, agenciesOk?}  autoApply and raising/removing dailyCap are user-only", run: async (x, u, a) => {
    if ("autoApply" in a) userOnly(x, "switch auto-apply on or off");
    if ("dailyCap" in a) { const cur = await prof.getSettings(u); if (cur.dailyCap != null && (a.dailyCap == null || a.dailyCap > cur.dailyCap)) userOnly(x, "raise or remove the daily cap"); }
    return prof.updateSettings(x, u, a);
  } },
  setFeedKey: { args: "{key}  add a Feed key the user bought (several keys add up; null removes them all). Never print the key back", run: async (_x, _u, a) => (await import("@/lib/sources/feed")).setFeedKey(a.key ?? null) },
  feedOffer: { args: "{answer: 'told'|'no'}  after brief.feedOffer: you told the user (quiet for a week), or they said no (never shown again)", run: async (_x, _u, a) => (await import("./offer")).answerOffer(a.answer) },
  feedStatus: { args: "{}  is the Feed connected, which packs, until when, jobs used and left", run: async () => { const f = await import("@/lib/sources/feed"); return (await f.feedKey()) ? f.feedStatus() : { ok: false, error: "no Feed key: free company boards only" }; }, read: true },

  // Email + interviews
  ingestEmail: { args: "{messageId, threadId?, from, fromName?, subject?, body, receivedAt?, reading?: {kind (acknowledgement|rejection|interview|assessment|offer|info_request|recruiter|job_alert|other), summary, applicationId?, needsReply?, nextStep?, company?, role?, isJobRelated?, interview?: {startAt?, endAt?, format?, location?, joinUrl?, schedulingLink?, proposedTimes[], withWhom?}}}  a job email you read in the user's mailbox: links it, updates the status, creates tasks; returns the label/archive to apply in the mailbox", run: async (x, u, a) => (await import("./inbox")).ingestEmail(x, u, a as never) },
  setEmailKind: { args: "{id, kind, applicationId?}  classify / re-link a stored email", run: async (x, u, a) => (await import("./inbox")).setEmailKind(x, u, a.id, a.kind, a.applicationId) },
  saveInterview: { args: "{id?, applicationId?, title, kind?, startAt?, endAt?, location?, joinUrl?, withWhom?, prep?, notes?, status?}", run: (x, u, { id, ...v }) => rec.saveInterview(x, u, id ?? null, { ...v, startAt: d(v.startAt), endAt: d(v.endAt) }) },

  // Tasks + log
  createTask: { args: "{title, description?, assignee? ('human'|'agent'), kind?, priority? 1-3, applicationId?, dueAt?}", run: (x, u, a) => rec.createTask(x, u, { ...a, dueAt: d(a.dueAt) } as never) },
  completeTask: { args: "{id, result?, cancelled?}", run: (x, u, a) => rec.completeTask(x, u, a.id, a.result, a.cancelled ? "cancelled" : "done") },
  logDecision: { args: "{summary, why, applicationId?}  record a decision or something done outside the app", run: async (x, u, a) => { if (!a.summary) throw new Error("summary is required"); await log(u, x, "decision", a.summary, { why: a.why, applicationId: a.applicationId }); } },
  searchLog: { args: "{q?, actor? (agent|you|auto), verb?, applicationId?, from?, to?, limit?}", run: (_x, u, a) => searchLog(u, { ...a, from: d(a.from), to: d(a.to) }), read: true },
  tick: { args: "{noApply?}  START EVERY SESSION WITH THIS in agent mode (there is no background worker): reads due company boards, runs due searches + the Feed, matches new jobs. With an API key also fit, CVs, applying", run: async (_x, u, a) => { const { db, schema } = await import("@/db/client"); const { eq } = await import("drizzle-orm"); const [usr] = await db.select().from(schema.users).where(eq(schema.users.id, u)); return pipe.tickUser(usr, { applyEnabled: !a.noApply }); } },
};

async function own(userId: string, id: string) {
  const { db, schema } = await import("@/db/client");
  const { and, eq } = await import("drizzle-orm");
  const [a] = await db.select({ id: schema.applications.id }).from(schema.applications).where(and(eq(schema.applications.id, id), eq(schema.applications.userId, userId)));
  if (!a) throw new Error("Application not found");
}

/** Run a named action for a user. `why` (any action) is stored on every log line it writes. */
export async function runAction(actor: Actor, userId: string, name: string, args: A = {}, source = "api") {
  const act = ACTIONS[name];
  if (!act) throw new Error(`Unknown action "${name}". Known: ${Object.keys(ACTIONS).join(", ")}`);
  const { why, ...rest } = args ?? {};
  const { result, logged } = await runLogged({ why: typeof why === "string" ? why : undefined, source }, () => act.run(actor, userId, rest));
  if (!logged && !act.read) await runLogged({ why, source }, () => log(userId, actor, `action.${name}`, name, { data: rest }));
  return result;
}
