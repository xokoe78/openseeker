// Allowed values for status fields + their display (label, tone, lucide icon name).
export type Tone = "slate" | "blue" | "indigo" | "violet" | "amber" | "orange" | "green" | "emerald" | "red" | "sky" | "pink";
export type Opt = { value: string; label: string; tone: Tone; icon: string };
const o = (value: string, label: string, tone: Tone, icon: string): Opt => ({ value, label, tone, icon });

/** Daily cap is optional (Settings; empty = no limit). Auto-apply with no cap: this gap between sends. */
export const MIN_APPLY_GAP_MIN = 5;

export const APP_STATUSES: Opt[] = [
  o("new", "Found", "slate", "Sparkle"),
  o("skipped", "Skipped", "slate", "SkipForward"),
  o("queued", "Good fit", "sky", "ThumbsUp"),
  o("ready", "Ready to send", "blue", "FileCheck"),
  o("applying", "Applying", "indigo", "Loader"),
  o("applied", "Applied", "indigo", "Send"),
  o("manual", "Apply yourself", "amber", "MousePointerClick"),
  o("needs_info", "Needs an answer", "amber", "CircleHelp"),
  o("failed", "Couldn't apply", "red", "TriangleAlert"),
  o("acknowledged", "Received", "violet", "MailCheck"),
  o("assessment", "Assessment", "orange", "ClipboardList"),
  o("interview", "Interview", "emerald", "Users"),
  o("offer", "Offer", "green", "Handshake"),
  o("hired", "Hired", "green", "Trophy"),
  o("rejected", "Rejected", "red", "XCircle"),
  o("withdrawn", "Withdrawn", "slate", "Undo2"),
  o("closed", "Job closed", "slate", "Archive"),
];

/** Statuses that count as "we sent an application". */
export const SENT = ["applied", "acknowledged", "assessment", "interview", "offer", "hired", "rejected", "withdrawn"];
/** Board columns after applying. */
export const BOARD = ["applied", "acknowledged", "assessment", "interview", "offer", "rejected"];

export const EMAIL_KINDS: Opt[] = [
  o("acknowledgement", "Received", "violet", "MailCheck"),
  o("rejection", "Rejection", "red", "XCircle"),
  o("interview", "Interview", "emerald", "Users"),
  o("assessment", "Assessment", "orange", "ClipboardList"),
  o("offer", "Offer", "green", "Handshake"),
  o("info_request", "They asked something", "amber", "CircleHelp"),
  o("recruiter", "Recruiter", "sky", "UserRound"),
  o("job_alert", "Job alert", "slate", "Bell"),
  o("other", "Other", "slate", "Mail"),
];

export const WORKPLACES: Opt[] = [
  o("remote", "Remote", "green", "House"),
  o("hybrid", "Hybrid", "sky", "Shuffle"),
  o("on_site", "On-site", "amber", "Building2"),
];

export const byValue = (opts: Opt[], v: string | null | undefined) =>
  opts.find((x) => x.value === v) ?? { value: v ?? "", label: v ?? "—", tone: "slate" as Tone, icon: "Circle" };

/** Countries offered in onboarding and searches: [ISO code, name]. Jobs are searched per country. */
export const COUNTRIES: [string, string][] = [
  ["US", "United States"], ["GB", "United Kingdom"], ["CA", "Canada"], ["IE", "Ireland"], ["AU", "Australia"], ["NZ", "New Zealand"],
  ["DE", "Germany"], ["FR", "France"], ["NL", "Netherlands"], ["ES", "Spain"], ["IT", "Italy"], ["PT", "Portugal"], ["BE", "Belgium"],
  ["CH", "Switzerland"], ["AT", "Austria"], ["SE", "Sweden"], ["DK", "Denmark"], ["NO", "Norway"], ["FI", "Finland"], ["PL", "Poland"],
  ["IN", "India"], ["SG", "Singapore"], ["JP", "Japan"], ["BR", "Brazil"], ["MX", "Mexico"], ["ZA", "South Africa"], ["AE", "United Arab Emirates"],
];
export const countryName = (code?: string | null) => COUNTRIES.find(([c]) => c === code?.toUpperCase())?.[1] ?? code ?? "";
export const countryCode = (name?: string | null) => COUNTRIES.find(([c, n]) => n.toLowerCase() === (name ?? "").trim().toLowerCase() || c === (name ?? "").trim().toUpperCase())?.[0] ?? null;
