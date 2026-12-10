/**
 * Where and how a job is applied to.
 *  - detectPlatform(url): which application system a URL belongs to.
 *  - findCompanyPosting(company, title): for jobs only seen on LinkedIn / Indeed / job boards, look for the same role
 *    on the company's own careers board (Greenhouse, Lever, Ashby, Workable public APIs: free, no key). Those forms can
 *    be filled automatically; LinkedIn Easy Apply and Indeed cannot (their terms forbid bots).
 *  - isPostingOpen(url): ask the board itself whether a posting is still open.
 */

export const AUTO_PLATFORMS = ["greenhouse", "lever", "ashby", "workable", "smartrecruiters", "teamtailor", "recruitee", "bamboohr", "personio", "pinpoint", "breezy", "jobvite", "other"] as const;
/** Never automated (terms of service / logins): the user applies, we prepare everything. */
export const MANUAL_PLATFORMS = ["linkedin", "indeed", "reed", "totaljobs", "cvlibrary", "glassdoor", "workday", "icims", "taleo", "successfactors", "oracle"];

export function detectPlatform(url?: string | null): string | null {
  if (!url) return null;
  let h: string;
  try { h = new URL(url).hostname.toLowerCase(); } catch { return null; }
  const rules: [RegExp, string][] = [
    [/greenhouse\.io$/, "greenhouse"], [/(^|\.)lever\.co$/, "lever"], [/ashbyhq\.com$/, "ashby"], [/workable\.com$/, "workable"],
    [/smartrecruiters\.com$/, "smartrecruiters"], [/teamtailor\.com$/, "teamtailor"], [/recruitee\.com$/, "recruitee"],
    [/bamboohr\.com$/, "bamboohr"], [/personio\.(de|com)$/, "personio"], [/pinpointhq\.com$/, "pinpoint"], [/breezy\.hr$/, "breezy"],
    [/jobvite\.com$/, "jobvite"], [/myworkdayjobs\.com$|workday\.com$/, "workday"], [/icims\.com$/, "icims"], [/taleo\.net$/, "taleo"],
    [/successfactors\.(com|eu)$|sapsf\./, "successfactors"], [/oraclecloud\.com$/, "oracle"],
    [/linkedin\.com$/, "linkedin"], [/indeed\.(com|co\.uk)$/, "indeed"], [/reed\.co\.uk$/, "reed"], [/totaljobs\.com$/, "totaljobs"],
    [/cv-library\.co\.uk$/, "cvlibrary"], [/glassdoor\./, "glassdoor"], [/adzuna\./, "adzuna"],
  ];
  for (const [re, p] of rules) if (re.test(h)) return p;
  return "other";
}

export const isAutomatable = (platform?: string | null) => !!platform && !MANUAL_PLATFORMS.includes(platform) && platform !== "adzuna";

const norm = (t: string) => {
  let s = t.toLowerCase();
  for (let i = 0; i < 3; i++) s = s.replace(/\([^()]*\)|\[[^[\]]*\]/g, " "); // nested "(UK Remote (Sitel), …)"
  return s.replace(/[^a-z0-9+#]+/g, " ").replace(/\s+/g, " ").trim();
};
/** Words that only describe where/how, not the role: "Data Analyst - Remote UK" = "Data Analyst". */
const NOISE = new Set(["remote", "uk", "gb", "united", "kingdom", "england", "london", "hybrid", "any", "location", "home", "based", "work", "from", "wfh", "permanent", "perm", "contract", "full", "time", "part", "fte", "months", "month", "m", "f", "d", "x", "all", "genders", "immediate", "start", "urgent", "and", "or", "in", "the", "a"]);
/** Same role? Exact normalised title, nearly all words shared, or only location/contract words differ. */
export function sameTitle(a: string, b: string) {
  const x = norm(a), y = norm(b);
  if (x === y) return true;
  const A = new Set(x.split(" ")), B = new Set(y.split(" "));
  const common = [...A].filter((w) => B.has(w)).length;
  if (common / Math.max(A.size, B.size) >= 0.8) return true;
  const diff = [...A].filter((w) => !B.has(w)).concat([...B].filter((w) => !A.has(w)));
  return common >= 2 && diff.every((w) => NOISE.has(w) || /^\d+$/.test(w));
}

function slugCandidates(company: string, domain?: string | null) {
  const base = company.toLowerCase().replace(/\b(ltd|limited|plc|llp|inc|group|uk|holdings)\b/g, "").replace(/&/g, "and").trim();
  const out = new Set<string>([
    base.replace(/[^a-z0-9]/g, ""), base.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
    ...(domain ? [domain.toLowerCase().replace(/^www\./, "").split(".")[0]] : []),
  ]);
  return [...out].filter((s) => s.length >= 2).slice(0, 3);
}

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const r = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(12_000) });
    return r.ok ? ((await r.json()) as T) : null;
  } catch { return null; }
}

/** The same role on the company's own board, if it runs one of the public-API boards. */
export async function findCompanyPosting(company: string, domain: string | null | undefined, title: string): Promise<{ url: string; platform: string } | null> {
  for (const slug of slugCandidates(company, domain)) {
    const gh = await getJson<{ jobs: { title: string; absolute_url: string }[] }>(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs`);
    const g = gh?.jobs?.find((j) => sameTitle(j.title, title));
    if (g) return { url: g.absolute_url, platform: "greenhouse" };
    const lv = await getJson<{ text: string; hostedUrl: string }[]>(`https://api.lever.co/v0/postings/${slug}?mode=json`);
    const l = Array.isArray(lv) ? lv.find((j) => sameTitle(j.text, title)) : null;
    if (l) return { url: l.hostedUrl, platform: "lever" };
    const ab = await getJson<{ jobs: { title: string; jobUrl: string }[] }>(`https://api.ashbyhq.com/posting-api/job-board/${slug}`);
    const a = ab?.jobs?.find((j) => sameTitle(j.title, title));
    if (a) return { url: a.jobUrl, platform: "ashby" };
    const wk = await getJson<{ jobs: { title: string; url: string }[] }>(`https://apply.workable.com/api/v1/widget/accounts/${slug}`);
    const w = wk?.jobs?.find((j) => sameTitle(j.title, title));
    if (w) return { url: w.url, platform: "workable" };
  }
  return null;
}

/** true = open, false = closed, null = can't tell (never close on doubt). */
export async function isPostingOpen(url: string): Promise<boolean | null> {
  try {
    const u = new URL(url);
    if (u.hostname === "jobs.ashbyhq.com") {
      const [org, id] = u.pathname.split("/").filter(Boolean);
      const b = await getJson<{ jobs?: { id: string }[] }>(`https://api.ashbyhq.com/posting-api/job-board/${org}`);
      return b?.jobs ? b.jobs.some((x) => x.id === id) : null;
    }
    if (/greenhouse\.io$/.test(u.hostname)) {
      const m = u.pathname.match(/^\/([^/]+)\/jobs\/(\d+)/);
      if (!m) return null;
      const r = await fetch(`https://boards-api.greenhouse.io/v1/boards/${m[1]}/jobs/${m[2]}`, { signal: AbortSignal.timeout(12_000) });
      return r.ok ? true : r.status === 404 ? false : null;
    }
    if (u.hostname === "jobs.lever.co" || u.hostname === "jobs.eu.lever.co") {
      const [org, id] = u.pathname.split("/").filter(Boolean);
      const api = u.hostname === "jobs.eu.lever.co" ? "api.eu.lever.co" : "api.lever.co";
      const r = await fetch(`https://${api}/v0/postings/${org}/${id}`, { signal: AbortSignal.timeout(12_000) });
      return r.ok ? true : r.status === 404 ? false : null;
    }
    return null;
  } catch { return null; }
}
