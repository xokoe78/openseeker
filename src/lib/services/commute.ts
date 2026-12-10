/**
 * Door-to-door commute for hybrid / on-site jobs, from the profile's home (postcode or city) to the job.
 *  - Places: postcodes.io for UK postcodes and places (free), OpenStreetMap Nominatim elsewhere (free, 1 request/s).
 *  - Time: TfL Journey Planner (free, London + South East England) for a weekday 09:00 arrival when both ends are in
 *    Great Britain; otherwise an estimate from the straight-line distance.
 * Results are cached in settings ("geo:…", "commute:…").
 */
import { eq } from "drizzle-orm";
import { db, schema } from "@/db/client";

type LL = { lat: number; lon: number };
export type Home = { postcode?: string | null; city?: string | null; country?: string | null };

async function cached<T>(key: string, fn: () => Promise<T | null>): Promise<T | null> {
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, key));
  if (row) return row.value as T;
  const v = await fn();
  if (v != null) await db.insert(schema.settings).values({ key, value: v as object }).onConflictDoNothing();
  return v;
}

async function json<T>(url: string): Promise<T | null> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(15_000), headers: { accept: "application/json", "user-agent": "OpenSeeker (open-source job search agent)" } });
    return r.ok ? ((await r.json()) as T) : null;
  } catch { return null; }
}

const isUK = (country?: string | null) => !country || /^(uk|gb|united kingdom|great britain|england|scotland|wales|northern ireland)$/i.test(country.trim());

let lastOsm = 0;
async function osm(q: string): Promise<LL | null> {
  const wait = lastOsm + 1100 - Date.now(); // Nominatim usage policy: at most 1 request per second
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastOsm = Date.now();
  const d = await json<{ lat: string; lon: string }[]>(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`);
  return d?.[0] ? { lat: Number(d[0].lat), lon: Number(d[0].lon) } : null;
}

async function geocodeHome(h: Home): Promise<LL | null> {
  if (h.postcode && isUK(h.country)) {
    const clean = h.postcode.replace(/\s+/g, "").toUpperCase();
    const pc = await cached(`geo:pc:${clean}`, async () => {
      const d = await json<{ result?: { latitude: number; longitude: number } }>(`https://api.postcodes.io/postcodes/${clean}`);
      return d?.result ? { lat: d.result.latitude, lon: d.result.longitude } : null;
    });
    if (pc) return pc;
  }
  const q = [h.postcode, h.city, h.country].filter(Boolean).join(", ");
  return q ? cached(`geo:q:${q.toLowerCase()}`, () => osm(q)) : null;
}

async function geocodePlace(place: string, country?: string | null): Promise<LL | null> {
  const q = place.split(/[;|]/)[0].trim();
  if (!q) return null;
  if (isUK(country)) {
    const first = q.split(",")[0].trim();
    const uk = await cached(`geo:place:${first.toLowerCase()}`, async () => {
      const d = await json<{ result?: { latitude: number; longitude: number }[] }>(`https://api.postcodes.io/places?q=${encodeURIComponent(first)}&limit=1`);
      const r = d?.result?.[0];
      return r ? { lat: r.latitude, lon: r.longitude } : null;
    });
    if (uk) return uk;
  }
  const full = country && !q.toLowerCase().includes(country.toLowerCase()) ? `${q}, ${country}` : q;
  return cached(`geo:q:${full.toLowerCase()}`, () => osm(full));
}

const km = (a: LL, b: LL) => {
  const R = 6371, dLat = ((b.lat - a.lat) * Math.PI) / 180, dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
};

function nextWeekday() {
  const d = new Date();
  do d.setDate(d.getDate() + 1); while ([0, 6].includes(d.getDay()));
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

/** Minutes from home to the job (null = unknown). */
export async function commuteMinutes(home: Home, job: { latitude?: number | null; longitude?: number | null; location?: string | null }) {
  const from = await geocodeHome(home);
  if (!from) return null;
  const to = job.latitude != null && job.longitude != null ? { lat: job.latitude, lon: job.longitude } : job.location ? await geocodePlace(job.location, home.country) : null;
  if (!to) return null;
  const k = `commute:${from.lat.toFixed(3)},${from.lon.toFixed(3)}|${to.lat.toFixed(3)},${to.lon.toFixed(3)}`;
  const v = await cached<{ min: number; how: string }>(k, async () => {
    if (isUK(home.country)) {
      const appKey = process.env.TFL_APP_KEY ? `&app_key=${process.env.TFL_APP_KEY}` : "";
      const d = await json<{ journeys?: { duration: number }[] }>(
        `https://api.tfl.gov.uk/Journey/JourneyResults/${from.lat},${from.lon}/to/${to.lat},${to.lon}?date=${nextWeekday()}&time=0900&timeIs=Arriving${appKey}`,
      );
      const best = d?.journeys?.map((j) => j.duration).sort((a, b) => a - b)[0];
      if (best) return { min: best, how: "tfl" };
    }
    return { min: Math.round(15 + km(from, to) * 2.2), how: "estimate" }; // rough public-transport estimate
  });
  return v?.min ?? null;
}
