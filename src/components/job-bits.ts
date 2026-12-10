/** Small display helpers for jobs. */
const symbol = (code: string | null) => {
  if (!code) return "";
  try { return new Intl.NumberFormat("en", { style: "currency", currency: code }).formatToParts(0).find((p) => p.type === "currency")?.value ?? `${code} `; } catch { return `${code} `; }
};
export const salary = (j: { salaryText: string | null; salaryMin: number | null; salaryMax: number | null; salaryCurrency: string | null }) => {
  if (j.salaryText) return j.salaryText;
  if (!j.salaryMin && !j.salaryMax) return null;
  const c = symbol(j.salaryCurrency);
  const k = (n: number | null) => (n ? (n >= 1000 ? `${c}${Math.round(n / 1000)}k` : `${c}${n}`) : "?");
  return j.salaryMin && j.salaryMax && j.salaryMin !== j.salaryMax ? `${k(j.salaryMin)}–${k(j.salaryMax)}` : k(j.salaryMax ?? j.salaryMin);
};

export const PLATFORM_LABEL: Record<string, string> = {
  greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby", workable: "Workable", smartrecruiters: "SmartRecruiters", teamtailor: "Teamtailor",
  recruitee: "Recruitee", bamboohr: "BambooHR", personio: "Personio", pinpoint: "Pinpoint", breezy: "Breezy", jobvite: "Jobvite", workday: "Workday",
  icims: "iCIMS", taleo: "Taleo", successfactors: "SuccessFactors", oracle: "Oracle", linkedin: "LinkedIn", indeed: "Indeed", reed: "Reed",
  totaljobs: "Totaljobs", cvlibrary: "CV-Library", glassdoor: "Glassdoor", adzuna: "Adzuna", other: "Company site",
};
