/**
 * Free job source: companies' own public job boards. Greenhouse, Lever, Ashby, Workable and SmartRecruiters publish
 * every open job of the companies that use them as public JSON, with no key and no cost. We read the boards listed in
 * the `boards` table (seeded from data/boards.json, grows on its own: every job that arrives with a board link adds
 * that company's board), keep only the jobs that fit one of the user's searches (title + country), and store them in
 * the catalogue. Jobs that disappear from a board are marked closed.
 *
 * Limits (why the paid Feed exists): only companies on the list, no recruitment agencies, nothing that is only posted
 * on LinkedIn / Indeed / job sites, no Workday companies.
 */
import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { db, schema } from "@/db/client";
import { upsertJob, type JobInput } from "./catalogue";
import { titleHas } from "@/lib/services/matching";

type Board = typeof schema.boards.$inferSelect;
type Search = typeof schema.searches.$inferSelect;
export const BOARD_PLATFORMS = ["greenhouse", "lever", "ashby", "workable", "smartrecruiters"] as const;

const UA = { accept: "application/json", "user-agent": "OpenSeeker (open-source job search agent)" };
async function getJson<T>(url: string): Promise<T | null> {
  try {
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(25_000) });
    return r.ok ? ((await r.json()) as T) : null;
  } catch { return null; }
}

const decode = (h: string) => h.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
const htmlToText = (h?: string | null) => h ? decode(decode(h)).replace(/<\/(p|div|li|h\d|br)>|<br\s*\/?>/gi, "\n").replace(/<li[^>]*>/gi, "- ").replace(/<[^>]+>/g, "").replace(/\n{3,}/g, "\n\n").trim() : null;
const workplaceOf = (...t: (string | null | undefined)[]) => {
  const s = t.filter(Boolean).join(" ").toLowerCase();
  return /\bhybrid\b/.test(s) ? "hybrid" : /\bremote\b|anywhere|work from home/.test(s) ? "remote" : /\bon-?site\b|in office|in-office/.test(s) ? "on_site" : null;
};

/* ---------- Country of a job (from its location text) ---------- */

const COUNTRY: [string, RegExp][] = [
  ["GB", /\b(UK|U\.K\.|United Kingdom|Great Britain|England|Scotland|Wales|Northern Ireland|London|Manchester|Edinburgh|Glasgow|Bristol|Birmingham|Leeds|Cambridge|Oxford|Belfast|Cardiff|Reading|Brighton|Newcastle|Liverpool|Sheffield|Nottingham)\b/i],
  ["US", /\b(USA|U\.S\.A?\.?|United States|US|America|New York|NYC|San Francisco|SF|Bay Area|Seattle|Austin|Boston|Chicago|Los Angeles|LA|Denver|Atlanta|Miami|Washington,? D\.?C\.?|Remote[ -]+US|Palo Alto|Mountain View|San Jose|San Diego|Dallas|Houston|Philadelphia|Portland|Phoenix|Salt Lake City|Pittsburgh|Raleigh|Minneapolis|Detroit|Nashville|[A-Z][a-z]+, (?:AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY))\b/],
  ["CA", /\b(Canada|Toronto|Vancouver|Montreal|Montréal|Ottawa|Calgary|Waterloo)\b/i],
  ["IE", /\b(Ireland|Dublin|Cork|Galway)\b/i],
  ["DE", /\b(Germany|Deutschland|Berlin|Munich|München|Hamburg|Frankfurt|Cologne|Köln|Stuttgart)\b/i],
  ["FR", /\b(France|Paris|Lyon|Marseille|Toulouse|Nantes|Lille|Bordeaux)\b/i],
  ["NL", /\b(Netherlands|Amsterdam|Rotterdam|Utrecht|The Hague|Eindhoven)\b/i],
  ["ES", /\b(Spain|España|Madrid|Barcelona|Valencia|Seville|Málaga)\b/i],
  ["IT", /\b(Italy|Italia|Milan|Milano|Rome|Roma|Turin|Torino)\b/i],
  ["PT", /\b(Portugal|Lisbon|Lisboa|Porto)\b/i],
  ["SE", /\b(Sweden|Stockholm|Gothenburg)\b/i],
  ["DK", /\b(Denmark|Copenhagen)\b/i],
  ["CH", /\b(Switzerland|Zurich|Zürich|Geneva|Lausanne)\b/i],
  ["PL", /\b(Poland|Warsaw|Kraków|Krakow|Wrocław)\b/i],
  ["AU", /\b(Australia|Sydney|Melbourne|Brisbane|Perth)\b/i],
  ["NZ", /\b(New Zealand|Auckland|Wellington)\b/i],
  ["IN", /\b(India|Bangalore|Bengaluru|Mumbai|Hyderabad|Pune|Delhi|Gurgaon|Gurugram|Chennai|Noida)\b/i],
  ["SG", /\b(Singapore)\b/i],
  ["JP", /\b(Japan|Tokyo)\b/i],
  ["BR", /\b(Brazil|São Paulo|Sao Paulo)\b/i],
  ["MX", /\b(Mexico|México|Mexico City|CDMX)\b/i],
];
const REGION: Record<string, RegExp> = {
  GB: /\b(EMEA|Europe)\b/i, IE: /\b(EMEA|Europe)\b/i, DE: /\b(EMEA|Europe|DACH)\b/i, FR: /\b(EMEA|Europe)\b/i, NL: /\b(EMEA|Europe)\b/i, ES: /\b(EMEA|Europe)\b/i,
  IT: /\b(EMEA|Europe)\b/i, PT: /\b(EMEA|Europe)\b/i, SE: /\b(EMEA|Europe|Nordics)\b/i, DK: /\b(EMEA|Europe|Nordics)\b/i, CH: /\b(EMEA|Europe|DACH)\b/i, PL: /\b(EMEA|Europe)\b/i,
  US: /\b(North America|Americas|AMER)\b/i, CA: /\b(North America|Americas|AMER)\b/i, AU: /\b(APAC|ANZ)\b/i, NZ: /\b(APAC|ANZ)\b/i, IN: /\bAPAC\b/i, SG: /\bAPAC\b/i, JP: /\bAPAC\b/i,
  BR: /\b(LATAM|Americas)\b/i, MX: /\b(LATAM|Americas|North America)\b/i,
};
/** Countries a location text points at ([] = unknown, e.g. "Remote"). */
export const countriesIn = (loc: string) => COUNTRY.filter(([, re]) => re.test(loc)).map(([c]) => c);
/** Could this job be in `country`? Named country, or a matching region ("Remote, EMEA"), or no place at all on a board that hires there. */
export function inCountry(loc: string, country: string, boardCountries: string[]) {
  const named = countriesIn(loc);
  if (named.length) return named.includes(country);
  if (REGION[country]?.test(loc)) return true;
  return /remote|anywhere|worldwide|global/i.test(loc) || !loc.trim() ? boardCountries.includes(country) : false;
}

/* ---------- Reading one board ---------- */

type Posting = Omit<JobInput, "source" | "company"> & { country: string[] };

async function readBoard(b: Board): Promise<Posting[] | null> {
  if (b.platform === "greenhouse") {
    type J = { id: number; title: string; absolute_url: string; location?: { name?: string }; updated_at?: string; first_published?: string; content?: string; offices?: { name?: string; location?: string }[] };
    const d = await getJson<{ jobs: J[] }>(`https://boards-api.greenhouse.io/v1/boards/${b.slug}/jobs?content=true`);
    if (!d?.jobs) return null;
    return d.jobs.map((j) => {
      const loc = [j.location?.name, ...(j.offices ?? []).map((o) => o.location ?? o.name)].filter(Boolean).join("; ");
      return { externalId: `greenhouse:${b.slug}:${j.id}`, title: j.title, description: htmlToText(j.content), location: j.location?.name ?? null, workplace: workplaceOf(j.location?.name, j.title),
        // The job's own location wins; offices only help when it names no country (offices are often mislabelled).
        url: j.absolute_url, applyUrl: j.absolute_url, postedAt: new Date(j.first_published ?? j.updated_at ?? Date.now()), country: [countriesIn(j.location?.name ?? "").length ? j.location!.name! : loc] };
    });
  }
  if (b.platform === "lever") {
    type J = { id: string; text: string; hostedUrl: string; applyUrl?: string; createdAt?: number; descriptionPlain?: string; additionalPlain?: string; lists?: { text: string; content: string }[]; workplaceType?: string; country?: string;
      categories?: { location?: string; allLocations?: string[]; commitment?: string }; salaryRange?: { min?: number; max?: number; currency?: string; interval?: string } };
    let d = await getJson<J[]>(`https://api.lever.co/v0/postings/${b.slug}?mode=json`);
    if (!Array.isArray(d) || !d.length) d = (await getJson<J[]>(`https://api.eu.lever.co/v0/postings/${b.slug}?mode=json`)) ?? d;
    if (!Array.isArray(d)) return null;
    return d.map((j) => {
      const loc = [j.categories?.location, ...(j.categories?.allLocations ?? []), j.country].filter(Boolean).join("; ");
      const lists = (j.lists ?? []).map((l) => `${l.text}\n${htmlToText(l.content)}`).join("\n\n");
      const yearly = j.salaryRange?.interval?.includes("year");
      return { externalId: `lever:${b.slug}:${j.id}`, title: j.text, description: [j.descriptionPlain, lists, j.additionalPlain].filter(Boolean).join("\n\n"), location: j.categories?.location ?? null,
        workplace: j.workplaceType === "remote" ? "remote" : j.workplaceType === "hybrid" ? "hybrid" : j.workplaceType === "onsite" ? "on_site" : workplaceOf(j.categories?.location),
        employment: /contract|temporary|freelance/i.test(j.categories?.commitment ?? "") ? ["contract"] : /full/i.test(j.categories?.commitment ?? "") ? ["full_time"] : [],
        salaryMin: yearly ? j.salaryRange?.min ?? null : null, salaryMax: yearly ? j.salaryRange?.max ?? null : null, salaryCurrency: yearly ? j.salaryRange?.currency ?? null : null,
        url: j.hostedUrl, applyUrl: j.applyUrl ?? j.hostedUrl, postedAt: j.createdAt ? new Date(j.createdAt) : null, country: [loc] };
    });
  }
  if (b.platform === "ashby") {
    type J = { id: string; title: string; location?: string; secondaryLocations?: { location?: string }[]; workplaceType?: string; isRemote?: boolean; employmentType?: string; publishedAt?: string;
      jobUrl: string; applyUrl?: string; descriptionPlain?: string; address?: { postalAddress?: { addressCountry?: string; addressLocality?: string } };
      compensation?: { summaryComponents?: { compensationType?: string; interval?: string; currencyCode?: string; minValue?: number; maxValue?: number }[]; compensationTierSummary?: string } };
    const d = await getJson<{ jobs: J[] }>(`https://api.ashbyhq.com/posting-api/job-board/${b.slug}?includeCompensation=true`);
    if (!d?.jobs) return null;
    return d.jobs.map((j) => {
      const loc = [j.location, ...(j.secondaryLocations ?? []).map((x) => x.location), j.address?.postalAddress?.addressCountry].filter(Boolean).join("; ");
      const sal = j.compensation?.summaryComponents?.find((c) => c.compensationType === "Salary" && /year/i.test(c.interval ?? ""));
      return { externalId: `ashby:${b.slug}:${j.id}`, title: j.title, description: j.descriptionPlain ?? null, location: j.location ?? null,
        workplace: j.workplaceType === "Remote" || j.isRemote ? "remote" : j.workplaceType === "Hybrid" ? "hybrid" : j.workplaceType === "OnSite" ? "on_site" : null,
        employment: j.employmentType === "Contract" || j.employmentType === "Temporary" ? ["contract"] : j.employmentType === "FullTime" ? ["full_time"] : [],
        salaryMin: sal?.minValue ?? null, salaryMax: sal?.maxValue ?? null, salaryCurrency: sal?.currencyCode ?? null, salaryText: j.compensation?.compensationTierSummary ?? null,
        url: j.jobUrl, applyUrl: j.applyUrl ?? j.jobUrl, postedAt: j.publishedAt ? new Date(j.publishedAt) : null, country: [loc] };
    });
  }
  if (b.platform === "workable") {
    type J = { title: string; shortcode: string; employment_type?: string; telecommuting?: boolean; city?: string; state?: string; country?: string; published_on?: string; created_at?: string; url: string; application_url?: string; description?: string; locations?: { city?: string; country?: string }[] };
    const d = await getJson<{ name?: string; jobs: J[] }>(`https://apply.workable.com/api/v1/widget/accounts/${b.slug}?details=true`);
    if (!d?.jobs) return null;
    return d.jobs.map((j) => {
      const loc = [j.city, j.state, j.country].filter(Boolean).join(", ");
      return { externalId: `workable:${b.slug}:${j.shortcode}`, title: j.title, description: htmlToText(j.description), location: loc || null, workplace: j.telecommuting ? "remote" : workplaceOf(loc, j.title),
        employment: /contract|temporary/i.test(j.employment_type ?? "") ? ["contract"] : /full/i.test(j.employment_type ?? "") ? ["full_time"] : [],
        url: j.url, applyUrl: j.application_url ?? j.url, postedAt: new Date(j.published_on ?? j.created_at ?? Date.now()), country: [[loc, ...(j.locations ?? []).map((l) => [l.city, l.country].join(" "))].join("; ")] };
    });
  }
  if (b.platform === "smartrecruiters") {
    type J = { id: string; name: string; releasedDate?: string; location?: { city?: string; region?: string; country?: string; remote?: boolean; fullLocation?: string }; typeOfEmployment?: { label?: string } };
    const out: Posting[] = [];
    for (let offset = 0; offset < 1000; offset += 100) {
      const d = await getJson<{ content: J[]; totalFound: number }>(`https://api.smartrecruiters.com/v1/companies/${b.slug}/postings?limit=100&offset=${offset}`);
      if (!d?.content) return offset ? out : null;
      for (const j of d.content) {
        const cc = (j.location?.country ?? "").toUpperCase();
        const loc = j.location?.fullLocation ?? [j.location?.city, j.location?.region, cc].filter(Boolean).join(", ");
        out.push({ externalId: `smartrecruiters:${b.slug}:${j.id}`, title: j.name, description: null, location: loc, workplace: j.location?.remote ? "remote" : workplaceOf(loc),
          employment: /contract|temporary/i.test(j.typeOfEmployment?.label ?? "") ? ["contract"] : [], url: `https://jobs.smartrecruiters.com/${b.slug}/${j.id}`, applyUrl: `https://jobs.smartrecruiters.com/${b.slug}/${j.id}`,
          postedAt: j.releasedDate ? new Date(j.releasedDate) : null, country: [`${loc}; ${cc === "GB" ? "UK" : cc === "US" ? "USA" : cc}`] });
      }
      if (offset + 100 >= d.totalFound) break;
    }
    return out;
  }
  return null;
}

/* ---------- Which jobs to keep ---------- */

/** Same title + country test as the search itself (matching.ts re-checks everything else). */
const wanted = (p: Posting, s: Search, boardCountries: string[]) =>
  (!s.titles.length || s.titles.some((e) => titleHas(p.title, e))) && !s.excludeTitles.some((e) => titleHas(p.title, e)) && inCountry(p.country.join("; "), s.country, boardCountries);

/* ---------- Seed + refresh ---------- */

/** Load data/boards.json into the table (new boards only). */
export async function seedBoards() {
  const file = join(process.cwd(), "data", "boards.json");
  let list: { platform: string; slug: string; companyName: string; countries?: string[] }[] = [];
  try { list = JSON.parse(readFileSync(file, "utf8")); } catch { return 0; }
  if (!list.length) return 0;
  const rows = await db.insert(schema.boards).values(list.map((b) => ({ platform: b.platform, slug: b.slug, companyName: b.companyName, countries: b.countries ?? [] })))
    .onConflictDoNothing().returning({ id: schema.boards.id });
  return rows.length;
}

/** Add one company board (from a URL like https://boards.greenhouse.io/acme or jobs.lever.co/acme/…, or platform + slug). */
export async function addBoard(input: { url?: string; platform?: string; slug?: string; companyName?: string }) {
  let platform = input.platform?.toLowerCase(), slug = input.slug;
  if (input.url) { const r = boardFromUrl(input.url); if (!r) throw new Error("Not a Greenhouse, Lever, Ashby, Workable or SmartRecruiters board link"); ({ platform, slug } = r); }
  if (!platform || !slug || !(BOARD_PLATFORMS as readonly string[]).includes(platform)) throw new Error(`Give a board url, or platform (${BOARD_PLATFORMS.join(", ")}) and slug`);
  const probe = { platform, slug } as Board;
  const jobs = await readBoard(probe);
  if (!jobs) throw new Error(`No public ${platform} board called "${slug}"`);
  const [row] = await db.insert(schema.boards).values({ platform, slug, companyName: input.companyName ?? slug.charAt(0).toUpperCase() + slug.slice(1), jobCount: jobs.length })
    .onConflictDoUpdate({ target: [schema.boards.platform, schema.boards.slug], set: { active: true, ...(input.companyName ? { companyName: input.companyName } : {}) } }).returning();
  return { ...row, openJobs: jobs.length };
}

/** Board behind a job/apply link, if it's one we can read. */
export function boardFromUrl(url: string): { platform: string; slug: string } | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  const h = u.hostname.toLowerCase(), seg = u.pathname.split("/").filter(Boolean);
  if (/(^|\.)greenhouse\.io$/.test(h)) { const slug = u.searchParams.get("for") ?? (seg[0] === "embed" ? null : seg[0]); return slug ? { platform: "greenhouse", slug } : null; }
  if (h === "jobs.lever.co" || h === "jobs.eu.lever.co") return seg[0] ? { platform: "lever", slug: seg[0] } : null;
  if (h === "jobs.ashbyhq.com") return seg[0] ? { platform: "ashby", slug: seg[0] } : null;
  if (h === "apply.workable.com") return seg[0] && seg[0] !== "api" && seg[0] !== "j" ? { platform: "workable", slug: seg[0] } : null;
  if (h === "jobs.smartrecruiters.com" || h === "careers.smartrecruiters.com") return seg[0] ? { platform: "smartrecruiters", slug: seg[0] } : null;
  return null;
}

/** A job arrived with a board link (from the Feed or by hand): remember that board so it's read for free next time. */
export async function learnBoard(url: string | null | undefined, companyName: string) {
  const b = url ? boardFromUrl(url) : null;
  if (!b) return;
  await db.insert(schema.boards).values({ platform: b.platform, slug: b.slug, companyName }).onConflictDoNothing();
}

/**
 * Read the boards that are due (not read for `everyHours`) and keep the jobs that fit any active search.
 * `limit` boards per call so one run never takes too long (the rest are read on the next run).
 */
export async function refreshBoards(opts: { everyHours?: number; limit?: number; force?: boolean } = {}) {
  const searches = await db.select().from(schema.searches).where(eq(schema.searches.active, true));
  if (!searches.length) return { boards: 0, jobs: 0, newJobs: 0, closed: 0 };
  const cutoff = new Date(Date.now() - (opts.everyHours ?? 6) * 3600_000);
  const due = await db.select().from(schema.boards).where(and(eq(schema.boards.active, true), opts.force ? sql`true` : or(isNull(schema.boards.lastFetchedAt), lt(schema.boards.lastFetchedAt, cutoff))))
    .orderBy(sql`${schema.boards.lastFetchedAt} asc nulls first`).limit(opts.limit ?? 60);
  let jobs = 0, newJobs = 0, closed = 0;
  const queue = [...due];
  const worker = async () => {
    for (let b = queue.shift(); b; b = queue.shift()) {
      const postings = await readBoard(b);
      if (!postings) { await db.update(schema.boards).set({ lastFetchedAt: new Date(), lastError: "board not reachable" }).where(eq(schema.boards.id, b.id)); continue; }
      const keep = postings.filter((p) => searches.some((s) => wanted(p, s, b.countries)));
      for (const p of keep) {
        const { country: _c, ...rest } = p; void _c;
        const r = await upsertJob({ ...rest, source: "ats", company: { name: b.companyName, domain: b.domain } });
        jobs++; if (r.isNew) newJobs++;
      }
      // Jobs from this board we still have open but the board no longer lists: closed.
      const live = new Set(postings.map((p) => p.externalId));
      const mine = await db.select({ id: schema.jobs.id, ext: schema.jobs.externalId }).from(schema.jobs)
        .where(and(eq(schema.jobs.source, "ats"), sql`${schema.jobs.externalId} like ${`${b.platform}:${b.slug}:%`}`, isNull(schema.jobs.closedAt)));
      const gone = mine.filter((m) => !live.has(m.ext)).map((m) => m.id);
      if (gone.length) { await db.update(schema.jobs).set({ closedAt: new Date() }).where(inArray(schema.jobs.id, gone)); closed += gone.length; }
      await db.update(schema.boards).set({ lastFetchedAt: new Date(), lastError: null, jobCount: postings.length }).where(eq(schema.boards.id, b.id));
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return { boards: due.length, jobs, newJobs, closed };
}
