/**
 * OpenSeeker schema (Postgres, local by default: see scripts/db.ts).
 *
 * Every table a person owns carries `userId` (a local install has one user, created by onboarding). Jobs and companies
 * are a shared catalogue: fetched once from the job sources, then matched to the user's searches.
 */
import { boolean, customType, index, integer, jsonb, pgTable, real, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });
const id = () => uuid("id").primaryKey().defaultRandom();
const created = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const ts = (n: string) => timestamp(n, { withTimezone: true });
const userRef = () => uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" });

/* ---------------- Accounts ---------------- */

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  /** owner = the person this install belongs to. */
  role: text("role").notNull().default("owner"),
  disabled: boolean("disabled").notNull().default(false),
  createdAt: created(),
});

/** Everything about the person that goes into applications. Edited in Profile (onboarding). One row per user. */
export const profiles = pgTable("profiles", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  firstName: text("first_name"),
  lastName: text("last_name"),
  /** Email used on applications (also the inbox the agent reads, if allowed). */
  email: text("email"),
  phone: text("phone"),
  city: text("city"),
  postcode: text("postcode"),
  country: text("country"),
  linkedinUrl: text("linkedin_url"),
  githubUrl: text("github_url"),
  portfolioUrl: text("portfolio_url"),
  headline: text("headline"),
  rightToWork: text("right_to_work"), // e.g. "British citizen", "Graduate visa until 2027"
  needsSponsorship: boolean("needs_sponsorship"),
  noticePeriod: text("notice_period"),
  availableFrom: text("available_from"),
  /** Salary floors per kind of role live on each search; this is the general expectation shown on forms. */
  salaryExpectation: text("salary_expectation"),
  dayRate: text("day_rate"),
  permanentOk: boolean("permanent_ok").notNull().default(true),
  contractOk: boolean("contract_ok").notNull().default(false),
  tempOk: boolean("temp_ok").notNull().default(false),
  /** Diversity questions on forms: always "prefer not to say" unless the user fills them. */
  eeo: jsonb("eeo").$type<Record<string, string>>().notNull().default({}),
  /** Base resume, structured (parsed from the upload, editable). Tailored versions derive from it and never add facts. */
  resume: jsonb("resume").$type<ResumeData | null>(),
  resumeDocId: uuid("resume_doc_id"),
  /** Free notes for the AI: achievements, preferences, things not on the CV (still only true facts). */
  extraFacts: text("extra_facts"),
  updatedAt: ts("updated_at").defaultNow(),
});

export type ResumeData = {
  name: string; headline?: string; email?: string; phone?: string; location?: string; links?: string[];
  summary?: string;
  experience: { title: string; company: string; location?: string; start: string; end: string; bullets: string[] }[];
  education: { qualification: string; institution: string; start?: string; end?: string; details?: string }[];
  skills: { group: string; items: string[] }[];
  certifications?: string[];
  projects?: { name: string; description: string; bullets?: string[] }[];
  languages?: string[];
  /** Notable clients/employers line under the profile (contract CVs). */
  clients?: string[];
};

/** Per-user automation settings. */
export const userSettings = pgTable("user_settings", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  autoApply: boolean("auto_apply").notNull().default(false),
  /** Optional applications-per-day limit; null = no limit. The agent may lower it, only the user can raise it. */
  dailyCap: integer("daily_cap"),
  /** Don't apply to the same company again within N days (unless forced). */
  companyCooldownDays: integer("company_cooldown_days").notNull().default(30),
  minScore: integer("min_score").notNull().default(60),
  /** Window when applications are sent (local hours, see timezone), spread through the day. */
  applyFrom: integer("apply_from").notNull().default(8),
  applyTo: integer("apply_to").notNull().default(20),
  /** IANA timezone for sending hours and "today" (null = this computer's timezone). */
  timezone: text("timezone"),
  /** Hours between two runs of the same search. */
  searchEveryHours: integer("search_every_hours").notNull().default(6),
  /** Companies the user always reviews before anything is sent (dream companies), even with auto-apply on. */
  reviewCompanies: text("review_companies").array().notNull().default([]),
  coverLetter: text("cover_letter").notNull().default("when_asked"), // always | when_asked | never
  tailorResume: boolean("tailor_resume").notNull().default(true),
  // Email (read by the agent with its own email tool, when the user allows it)
  emailLabel: text("email_label").notNull().default("Job Applications"),
  emailArchive: boolean("email_archive").notNull().default(true),
  /** Interview invites and offers stay in the inbox (and labelled) even when archiving is on. */
  keepImportantInInbox: boolean("keep_important_in_inbox").notNull().default(true),
  agenciesOk: boolean("agencies_ok").notNull().default(true),
  updatedAt: ts("updated_at").defaultNow(),
});

/** Questions met on application forms and the user's answers (reused on every form). */
export const answers = pgTable("answers", {
  id: id(),
  userId: userRef(),
  question: text("question").notNull(),
  answer: text("answer"), // null = still waiting for the user
  /** Where we met it first. */
  applicationId: uuid("application_id"),
  createdAt: created(),
  answeredAt: ts("answered_at"),
}, (t) => [index("answers_user").on(t.userId)]);

/** Companies never to apply to. Matched on name (normalised) or domain. */
export const blocklist = pgTable("blocklist", {
  id: id(),
  userId: userRef(),
  name: text("name").notNull(),
  domain: text("domain"),
  reason: text("reason"),
  createdAt: created(),
}, (t) => [index("blocklist_user").on(t.userId)]);

/* ---------------- Searches ---------------- */

export const searches = pgTable("searches", {
  id: id(),
  userId: userRef(),
  name: text("name").notNull(),
  /** Lower number = applied to first. */
  priority: integer("priority").notNull().default(1),
  active: boolean("active").notNull().default(true),
  /** Title keywords: any entry matches when all its words are in the title. */
  titles: text("titles").array().notNull().default([]),
  excludeTitles: text("exclude_titles").array().notNull().default([]),
  /** The description must mention at least one of these (e.g. Python). */
  mustMention: text("must_mention").array().notNull().default([]),
  excludeMentions: text("exclude_mentions").array().notNull().default([]),
  workplace: text("workplace").array().notNull().default(["remote"]), // remote | hybrid | on_site
  /** ISO country code of the jobs, e.g. GB, US, FR. */
  country: text("country").notNull().default("US"),
  /** Hybrid / on-site: job location must match one of these (regex, case-insensitive), e.g. London, Brooklyn|Manhattan. Empty = anywhere. */
  locations: text("locations").array().notNull().default([]),
  /** Hybrid / on-site: max door-to-door minutes from the profile postcode. */
  maxCommuteMin: integer("max_commute_min"),
  minSalary: integer("min_salary"),
  minDayRate: integer("min_day_rate"),
  /** Minimum AI fit score for this search (empty = the Settings minimum). E.g. lower for contracts the user applies to broadly. */
  minScore: integer("min_score"),
  employment: text("employment").array().notNull().default([]), // full_time | contract | temporary (empty = any)
  seniority: text("seniority").array().notNull().default([]),
  maxAgeDays: integer("max_age_days").notNull().default(30),
  /** Jobs fetched per run from the OpenSeeker Feed (counts towards the pass's fair-use limit). */
  perRun: integer("per_run").notNull().default(40),
  /** Extra guidance for the AI fit check, e.g. "BI/Data analyst work, not data engineering". */
  notes: text("notes"),
  /** Base CV for this search (e.g. a product-focused version for a product search), used for the fit check and tailoring. Null = the profile's resume. */
  resume: jsonb("resume").$type<ResumeData | null>(),
  lastRunAt: ts("last_run_at"),
  createdAt: created(),
}, (t) => [index("searches_user").on(t.userId)]);

/* ---------------- Shared catalogue ---------------- */

export const companies = pgTable("companies", {
  id: id(),
  name: text("name").notNull(),
  domain: text("domain").unique(),
  website: text("website"),
  linkedinUrl: text("linkedin_url"),
  logoUrl: text("logo_url"),
  industry: text("industry"),
  headcount: integer("headcount"),
  description: text("description"),
  isAgency: boolean("is_agency").notNull().default(false),
  createdAt: created(),
});

/**
 * Free source: public job boards of companies (Greenhouse, Lever, Ashby, Workable, SmartRecruiters APIs, no key).
 * Seeded from data/boards.json; the user or the agent can add more (Settings → Company boards, or `do addBoard`).
 */
export const boards = pgTable("boards", {
  id: id(),
  platform: text("platform").notNull(), // greenhouse | lever | ashby | workable | smartrecruiters
  slug: text("slug").notNull(),
  companyName: text("company_name").notNull(),
  domain: text("domain"),
  /** Country codes this company hires in (hint only; every job's own location is still checked). */
  countries: text("countries").array().notNull().default([]),
  active: boolean("active").notNull().default(true),
  lastFetchedAt: ts("last_fetched_at"),
  lastError: text("last_error"),
  jobCount: integer("job_count"),
  createdAt: created(),
}, (t) => [uniqueIndex("boards_platform_slug").on(t.platform, t.slug)]);

export const jobs = pgTable("jobs", {
  id: id(),
  source: text("source").notNull(), // feed | ats | manual
  externalId: text("external_id").notNull(),
  companyId: uuid("company_id").references(() => companies.id),
  companyName: text("company_name").notNull(),
  title: text("title").notNull(),
  description: text("description"),
  location: text("location"),
  latitude: real("latitude"),
  longitude: real("longitude"),
  workplace: text("workplace"), // remote | hybrid | on_site
  employment: text("employment").array().notNull().default([]),
  seniority: text("seniority"),
  salaryMin: integer("salary_min"),
  salaryMax: integer("salary_max"),
  salaryCurrency: text("salary_currency"),
  salaryText: text("salary_text"),
  /** Where the posting was found (job board page). */
  url: text("url"),
  /** The company's own application page when known (Greenhouse, Lever, Ashby…). */
  applyUrl: text("apply_url"),
  /** greenhouse | lever | ashby | workable | smartrecruiters | teamtailor | recruitee | bamboohr | workday | linkedin | indeed | reed | other */
  platform: text("platform"),
  easyApply: boolean("easy_apply"),
  skills: text("skills").array().notNull().default([]),
  postedAt: ts("posted_at"),
  firstSeenAt: ts("first_seen_at").notNull().defaultNow(),
  closedAt: ts("closed_at"),
  raw: jsonb("raw"),
}, (t) => [uniqueIndex("jobs_source_ext").on(t.source, t.externalId), index("jobs_company").on(t.companyId)]);

/* ---------------- The pipeline (per user) ---------------- */

/**
 * One row per (user, job): from "found" to "hired". Statuses:
 *  new → skipped | queued → ready → applying → applied | manual | needs_info | failed
 *  after applying: acknowledged → assessment → interview → offer → hired, or rejected / withdrawn / closed
 */
export const applications = pgTable("applications", {
  id: id(),
  userId: userRef(),
  jobId: uuid("job_id").notNull().references(() => jobs.id),
  searchId: uuid("search_id").references(() => searches.id, { onDelete: "set null" }),
  status: text("status").notNull().default("new"),
  statusReason: text("status_reason"),
  statusAt: ts("status_at").defaultNow(),
  // Fit check
  score: integer("score"),
  fit: jsonb("fit").$type<Fit | null>(),
  commuteMin: integer("commute_min"),
  // Materials
  resumeDocId: uuid("resume_doc_id"),
  coverLetterDocId: uuid("cover_letter_doc_id"),
  coverLetter: text("cover_letter"),
  // Applying
  method: text("method"), // form | manual | email
  attempts: integer("attempts").notNull().default(0),
  appliedAt: ts("applied_at"),
  applyLog: jsonb("apply_log").$type<{ at: string; step: string; detail?: string }[]>().notNull().default([]),
  /** Answers we gave on the form (question → answer), for the record and for interviews. */
  formAnswers: jsonb("form_answers").$type<{ q: string; a: string }[]>().notNull().default([]),
  lastEmailAt: ts("last_email_at"),
  nextStep: text("next_step"),
  notes: text("notes"),
  /** Forced by the user: apply even if a rule says skip (cooldown, score). */
  forced: boolean("forced").notNull().default(false),
  createdAt: created(),
}, (t) => [uniqueIndex("applications_user_job").on(t.userId, t.jobId), index("applications_user_status").on(t.userId, t.status)]);

export type Fit = {
  summary: string;
  matched: string[];
  missing: string[];
  redFlags: string[];
  salaryOk: boolean | null;
  seniorityOk: boolean | null;
  recommend: "apply" | "skip";
};

/** Files: base resume upload, tailored resumes, cover letters, form screenshots (proof). */
export const documents = pgTable("documents", {
  id: id(),
  userId: userRef(),
  applicationId: uuid("application_id"),
  kind: text("kind").notNull(), // resume_upload | resume | cover_letter | screenshot
  filename: text("filename").notNull(),
  mimeType: text("mime_type").notNull(),
  size: integer("size").notNull(),
  data: bytea("data").notNull(),
  textContent: text("text_content"),
  createdAt: created(),
}, (t) => [index("documents_user").on(t.userId), index("documents_app").on(t.applicationId)]);

/** Job-related emails the agent read from the user's mailbox. Only metadata + text; the email stays in the mailbox. */
export const emails = pgTable("emails", {
  id: id(),
  userId: userRef(),
  messageId: text("message_id").notNull(),
  threadId: text("thread_id"),
  fromAddr: text("from_addr"),
  fromName: text("from_name"),
  subject: text("subject"),
  snippet: text("snippet"),
  body: text("body"),
  receivedAt: ts("received_at"),
  /** acknowledgement | rejection | interview | assessment | offer | info_request | recruiter | job_alert | other */
  kind: text("kind"),
  summary: text("summary"),
  applicationId: uuid("application_id"),
  labelled: boolean("labelled").notNull().default(false),
  archived: boolean("archived").notNull().default(false),
  needsReply: boolean("needs_reply").notNull().default(false),
  /** The AI's reading of the email (company, role, interview details…), kept so a manual re-classification can re-apply it. */
  details: jsonb("details").$type<Record<string, unknown> | null>(),
  handledAt: ts("handled_at"),
  createdAt: created(),
}, (t) => [uniqueIndex("emails_user_message").on(t.userId, t.messageId)]);

export const interviews = pgTable("interviews", {
  id: id(),
  userId: userRef(),
  applicationId: uuid("application_id"),
  title: text("title").notNull(),
  kind: text("kind").notNull().default("interview"), // screen | interview | technical | assessment | final
  startAt: ts("start_at"),
  endAt: ts("end_at"),
  location: text("location"),
  joinUrl: text("join_url"),
  withWhom: text("with_whom"),
  prep: text("prep"),
  notes: text("notes"),
  status: text("status").notNull().default("scheduled"), // to_schedule | scheduled | done | cancelled
  createdAt: created(),
}, (t) => [index("interviews_user").on(t.userId)]);

/** To-dos: for the user (assignee human) or for the agent's routine (assignee agent). */
export const tasks = pgTable("tasks", {
  id: id(),
  userId: userRef(),
  assignee: text("assignee").notNull().default("human"), // human | agent
  kind: text("kind").notNull().default("todo"), // todo | answer | apply_manually | reply | interview | review
  title: text("title").notNull(),
  description: text("description"),
  status: text("status").notNull().default("todo"), // todo | done | cancelled
  priority: integer("priority").notNull().default(2),
  applicationId: uuid("application_id"),
  answerId: uuid("answer_id"),
  emailId: uuid("email_id"),
  dueAt: ts("due_at"),
  result: text("result"),
  doneAt: ts("done_at"),
  createdAt: created(),
}, (t) => [index("tasks_user_status").on(t.userId, t.status)]);

/** The business log: every action, who did it and why. */
export const activities = pgTable("activities", {
  id: id(),
  userId: uuid("user_id"), // null = system-wide (e.g. a job import)
  actor: text("actor").notNull(), // user:<id> | agent | system
  verb: text("verb").notNull(),
  summary: text("summary").notNull(),
  why: text("why"),
  source: text("source"),
  entityType: text("entity_type"),
  entityId: text("entity_id"),
  applicationId: uuid("application_id"),
  data: jsonb("data"),
  createdAt: created(),
}, (t) => [index("activities_user_created").on(t.userId, t.createdAt)]);

/** Global key/value (source cursors, worker heartbeat, geocode cache…). */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: ts("updated_at").defaultNow(),
});
