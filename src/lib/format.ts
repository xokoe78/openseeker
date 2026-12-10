import { formatDistanceToNowStrict, format } from "date-fns";

const EURO = ["IE", "DE", "FR", "NL", "ES", "IT", "PT", "BE", "AT", "FI", "GR", "LU", "SK", "SI", "EE", "LV", "LT", "MT", "CY", "HR"];
const CURRENCY: Record<string, string> = { GB: "GBP", US: "USD", CA: "CAD", AU: "AUD", NZ: "NZD", IN: "INR", SG: "SGD", CH: "CHF", SE: "SEK", DK: "DKK", NO: "NOK", PL: "PLN", JP: "JPY", BR: "BRL", MX: "MXN", ZA: "ZAR", AE: "AED" };
/** Currency of a country code (searches store ISO country codes). */
export const currencyOf = (country?: string | null) => (country && EURO.includes(country.toUpperCase()) ? "EUR" : CURRENCY[(country ?? "").toUpperCase()] ?? "USD");
/** An amount in the currency of `country` (e.g. a search's salary floor). */
export const money = (n: number | string | null | undefined, country?: string | null, compact = false) =>
  n === null || n === undefined || n === "" ? "—" :
  new Intl.NumberFormat("en", { style: "currency", currency: currencyOf(country), maximumFractionDigits: 0, notation: compact ? "compact" : "standard" }).format(Number(n));

export const ago = (d: Date | string | null | undefined) => (d ? formatDistanceToNowStrict(new Date(d), { addSuffix: true }) : "—");
export const daysSince = (d: Date | string | null | undefined) => (d ? Math.floor((Date.now() - new Date(d).getTime()) / 86400_000) : null);
export const day = (d: Date | string | null | undefined) => (d ? format(new Date(d), "d MMM yyyy") : "—");
export const dayShort = (d: Date | string | null | undefined) => (d ? format(new Date(d), "d MMM") : "—");
/** Times and dates in the user's timezone (Settings) when given, else this computer's. */
export const time = (d: Date | string, tz?: string) => new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", timeZone: tz }).format(new Date(d));
export const dateTime = (d: Date | string | null | undefined, tz?: string) => (d ? new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: tz }).format(new Date(d)) : "—");
export const fullName = (p: { firstName?: string | null; lastName?: string | null } | null | undefined) => (p ? `${p.firstName ?? ""} ${p.lastName ?? ""}`.trim() : "");
export const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 1000) / 10}%` : "—");
/** External link from a stored URL that may lack its scheme ("www.x.com" would otherwise open as a page inside the ATS). */
export const extUrl = (u: string | null | undefined) => (!u ? undefined : /^https?:\/\//i.test(u) ? u : `https://${u.replace(/^\/+/, "")}`);
