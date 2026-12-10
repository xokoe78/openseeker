/** Wall-clock helpers in the user's timezone (Settings → Timezone; default: this computer's). */
export const systemTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** Current hour/weekday in `tz` and the UTC instant of today's local midnight there. */
export function localNow(tz: string = systemTz()) {
  const now = new Date();
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" }).formatToParts(now).map((p) => [p.type, p.value]));
  const offsetMin = Math.round((new Date(now.toLocaleString("en-US", { timeZone: tz })).getTime() - new Date(now.toLocaleString("en-US", { timeZone: "UTC" })).getTime()) / 60000);
  const midnight = new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) - offsetMin * 60000);
  return { hour: Number(parts.hour), weekday: parts.weekday as string, midnight, tz };
}

/** "2026-12-09T14:00" typed in a <input type="datetime-local"> = wall-clock time in `tz` → the real instant. */
export function fromLocalInput(v: string | null, tz: string = systemTz()) {
  if (!v) return null;
  const guess = new Date(`${v}:00Z`);
  if (Number.isNaN(guess.getTime())) return null;
  const shown = new Date(guess.toLocaleString("en-US", { timeZone: tz })).getTime() - new Date(guess.toLocaleString("en-US", { timeZone: "UTC" })).getTime();
  return new Date(guess.getTime() - shown);
}

/** An instant → value for <input type="datetime-local"> in `tz`. */
export const toLocalInput = (d: Date | null, tz: string = systemTz()) =>
  d ? new Intl.DateTimeFormat("sv-SE", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(d).replace(" ", "T") : "";

/** Now, as a timestamp (a function so server components stay pure for the linter). */
export const nowMs = () => Date.now();
/** The instant `days` days ago. */
export const daysAgo = (days: number) => new Date(Date.now() - days * 864e5);
