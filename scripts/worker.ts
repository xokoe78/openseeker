/**
 * The worker: runs the pipeline every minute while OpenSeeker is running (started by `npm start`, or alone with
 * `npm run worker`): free company boards and the Feed, matching, and with ANTHROPIC_API_KEY also fit, CVs, applying.
 *
 * Only one worker runs at a time (Postgres advisory lock), so two terminals never double-apply.
 * `--once` runs a single tick and exits; `--no-apply` never submits an application (safe for local testing).
 */
import "./env";
import { db, pg, schema } from "../src/db/client";
import { activeUser, checkOpenPostings, tickUser } from "../src/lib/services/pipeline";

const once = process.argv.includes("--once");
const noApply = process.argv.includes("--no-apply") || process.env.WORKER_NO_APPLY === "1";
const LOCK = 7_340_201;
const lastPostingCheck = new Map<string, string>();

async function setting(key: string, value: unknown) {
  await db.insert(schema.settings).values({ key, value: value as object }).onConflictDoUpdate({ target: schema.settings.key, set: { value: value as object, updatedAt: new Date() } });
}

async function tick() {
  const users = (await db.select().from(schema.users)).filter(activeUser);
  for (const u of users) {
    const t0 = Date.now();
    try {
      const out = await tickUser(u, { applyEnabled: !noApply });
      // Once a day: postings we still plan to apply to that closed.
      const today = new Date().toISOString().slice(0, 10);
      if (lastPostingCheck.get(u.id) !== today) { lastPostingCheck.set(u.id, today); out.postingsClosed = await checkOpenPostings(u.id).catch(() => 0); }
      const meaningful = Object.entries(out).filter(([, v]) => v != null && v !== 0 && !(typeof v === "object" && !Object.keys(v as object).length));
      if (meaningful.length) console.log(new Date().toISOString(), u.email, `${Date.now() - t0}ms`, JSON.stringify(Object.fromEntries(meaningful)));
    } catch (e) {
      console.error(new Date().toISOString(), u.email, "tick failed:", e);
    }
  }
  await setting("worker.heartbeat", { at: new Date().toISOString(), users: users.length, noApply });
}

async function main() {
  const conn = await pg.reserve();
  // Only one worker at a time. During a deploy the old container still holds the lock for a few seconds: wait for it.
  for (let waited = 0; ; waited++) {
    const [{ ok }] = await conn`select pg_try_advisory_lock(${LOCK}) as ok`;
    if (ok) break;
    if (once) { console.log("Another worker holds the lock: not running (--once)."); conn.release(); await pg.end(); return; }
    if (waited === 0) console.log("Another worker holds the lock: waiting for it…");
    await new Promise((r) => setTimeout(r, 30_000));
  }
  console.log(`Worker started${noApply ? " (no-apply mode)" : ""}`);
  do {
    const started = Date.now();
    await tick().catch((e) => console.error("tick error", e));
    if (once) break;
    await new Promise((r) => setTimeout(r, Math.max(5_000, 60_000 - (Date.now() - started))));
  } while (true);
  await conn`select pg_advisory_unlock(${LOCK})`;
  conn.release();
  await pg.end();
  // The shared Chromium keeps the process alive: exit explicitly after --once.
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
