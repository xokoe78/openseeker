/** Per-platform shortcuts: go straight to the application form when the board has a known form URL. */

export function formUrl(url: string, platform: string | null): string {
  try {
    const u = new URL(url);
    if (platform === "lever" && /lever\.co$/.test(u.hostname) && !/\/apply\/?$/.test(u.pathname)) {
      const parts = u.pathname.split("/").filter(Boolean);
      if (parts.length === 2) return `${u.origin}/${parts[0]}/${parts[1]}/apply`;
    }
    if (platform === "ashby" && u.hostname === "jobs.ashbyhq.com" && !/\/application\/?$/.test(u.pathname)) {
      const parts = u.pathname.split("/").filter(Boolean);
      if (parts.length === 2) return `${u.origin}/${parts[0]}/${parts[1]}/application`;
    }
    if (platform === "workable" && /workable\.com$/.test(u.hostname) && /\/j\/[A-Z0-9]+\/?$/i.test(u.pathname)) return `${u.origin}${u.pathname.replace(/\/$/, "")}/apply/`;
    if (platform === "smartrecruiters" && u.hostname === "jobs.smartrecruiters.com") return url; // "I'm interested" opens the form
  } catch { /* keep the url */ }
  return url;
}

/** Sites that always need an account before applying: hand to the user. */
export const ACCOUNT_SITES = /myworkdayjobs\.com|workday\.com|taleo\.net|icims\.com|successfactors|oraclecloud\.com|jobs\.sap\.com/i;
