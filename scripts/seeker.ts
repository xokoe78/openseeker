/**
 * seeker: the agent's command line into OpenSeeker (same services, same log as the dashboard).
 *
 *   npm run seeker -- doctor                     what is installed / connected, and what doesn't work without it
 *   npm run seeker -- brief                      what needs doing now (start every session with this)
 *   npm run seeker -- list <resource> [k=v ...] [--limit=50]
 *   npm run seeker -- show <resource> <id>
 *   npm run seeker -- log [words…] [--actor=agent] [--verb=decision] [--app=<applicationId>] [--since=2026-12-01]
 *   npm run seeker -- actions                    every action + its arguments
 *   npm run seeker -- do <action> '<json>' | @file.json   perform an action as "agent" (add "why" to explain it)
 *   npm run seeker -- sql "select ..."           read-only SQL
 *
 * Needs OpenSeeker running (`npm start`) when it uses the built-in database.
 */
import "./env";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { LOCAL_DB_PORT, ROOT, portOpen, usesLocalDb } from "./db";

// JSON argument, or @path to read it from a file (long JSON, e.g. a whole CV, is easier through a file).
const jsonArg = (a?: string) => {
  if (!a) return {};
  try { return JSON.parse(a.startsWith("@") ? readFileSync(a.slice(1), "utf8") : a); }
  catch (e) { throw new Error(`The JSON argument doesn't parse (${(e as Error).message}). Tip: put it in a file and pass @file.json`); }
};

const [cmd, ...rest] = process.argv.slice(2);
const flags = Object.fromEntries(rest.filter((a) => a.startsWith("--")).map((a) => { const [k, ...v] = a.slice(2).split("="); return [k, v.join("=") || "1"]; }));
const args = rest.filter((a) => !a.startsWith("--"));
const out = (v: unknown) => console.log(JSON.stringify(v, (_k, x) => (typeof x === "string" && x.length > 4000 ? x.slice(0, 4000) + "…[truncated]" : x), 2));
const kv = (pairs: string[]) => Object.fromEntries(pairs.map((p) => { const [k, ...v] = p.split("="); return [k, v.join("=")]; }));
const logFilter = () => ({ q: args.join(" ") || undefined, actor: flags.actor, verb: flags.verb, applicationId: flags.app, from: flags.since, to: flags.until, limit: Number(flags.limit ?? 30) });

function usage() {
  console.log("usage: npm run seeker -- doctor | brief | list <resource> [k=v] | show <resource> <id> | log [words] | actions | do <action> '<json>' | sql \"select ...\"");
}

/** Chromium for Playwright installed? */
function chromiumInstalled() {
  const base = process.env.PLAYWRIGHT_BROWSERS_PATH ?? (process.platform === "win32" ? path.join(os.homedir(), "AppData", "Local", "ms-playwright") : process.platform === "darwin" ? path.join(os.homedir(), "Library", "Caches", "ms-playwright") : path.join(os.homedir(), ".cache", "ms-playwright"));
  try { return readdirSync(base).some((d) => d.startsWith("chromium")); } catch { return false; }
}

async function doctor() {
  const checks: { piece: string; ok: boolean; detail: string; withoutIt: string }[] = [];
  const add = (piece: string, ok: boolean, detail: string, withoutIt: string) => checks.push({ piece, ok, detail, withoutIt });
  const [maj, min] = process.versions.node.split(".").map(Number);
  add("Node.js 20.9+", maj > 20 || (maj === 20 && min >= 9), process.versions.node, "Nothing runs. Install from https://nodejs.org");
  add("Setup done (.env)", !!process.env.DATABASE_URL, process.env.DATABASE_URL ? "found" : "missing", "Run: npm run setup");
  const dbUp = process.env.DATABASE_URL ? (usesLocalDb() ? await portOpen(LOCAL_DB_PORT) : true) : false;
  add("Database running", dbUp, usesLocalDb() ? "built-in (./data/db)" : "your own Postgres", "The dashboard and these commands need it. Run: npm start (leave it running)");
  add("Dashboard built", existsSync(path.join(ROOT, ".next", "BUILD_ID")), "", "Run: npm run setup");
  const port = Number(process.env.PORT ?? 3210);
  add("OpenSeeker running", await portOpen(port), `http://localhost:${port}`, "Run: npm start (leave it running in the background)");
  add("Playwright Chromium", chromiumInstalled(), "", "No CV PDFs and no automatic form filling. Run: npx playwright install chromium");
  add("Mode", true, process.env.ANTHROPIC_API_KEY ? "autopilot (ANTHROPIC_API_KEY set): the app also checks fit, tailors and applies on its own" : "agent mode (normal): you check fit, tailor CVs and fill forms in your sessions; no API key needed", "")
  let user = false, feed = false, boards = 0;
  if (dbUp) {
    const { localUser } = await import("../src/lib/services/account");
    const { feedKey } = await import("../src/lib/sources/feed");
    const { db, pg, schema } = await import("../src/db/client");
    const { sql } = await import("drizzle-orm");
    try {
      user = !!(await localUser()); feed = !!(await feedKey());
      [{ boards }] = await db.select({ boards: sql<number>`count(*)::int` }).from(schema.boards);
      add("Database reachable", true, "", "");
    } catch (e) {
      const err = e as { message?: string; cause?: { message?: string } };
      add("Database reachable", false, (err.cause?.message ?? err.message ?? String(e)).slice(0, 160),
        "Another OpenSeeker folder may be running on the same port: run npm run stop there, then npm start here");
    }
    await pg.end().catch(() => {});
  }
  add("Account (onboarding)", user, user ? "done" : "not yet", "Onboard the user: http://localhost:3210/onboarding, or do setup + saveSearch in chat");
  add("Free company boards", boards > 0, `${boards} companies`, "No free jobs. Restart OpenSeeker (npm start) to load data/boards.json");
  add("OpenSeeker Feed (optional)", feed, feed ? "connected" : "not connected", "Free company boards only: no LinkedIn, Indeed or recruiter jobs. Pass at https://openseeker.app/feed");
  add("Email access (your own email tool)", false, "checked by you, not by the app", "Ask the user. Without it: statuses only change when the user tells you; no interview alerts");
  out({ ready: checks.filter((c) => !["OpenSeeker Feed (optional)", "Email access (your own email tool)"].includes(c.piece)).every((c) => c.ok), checks });
}

async function main() {
  if (!cmd || cmd === "help") return usage();
  if (cmd === "doctor") return doctor();
  if (!process.env.DATABASE_URL) throw new Error("OpenSeeker isn't set up yet: run `npm run setup`");
  if (cmd === "actions") {
    const { ACTIONS } = await import("../src/lib/services/registry");
    console.log(`${"setup".padEnd(16)} {firstName, lastName?, email} (or {name, email})  create the user's account (first step of onboarding in chat)`);
    return Object.entries(ACTIONS).forEach(([k, v]) => console.log(`${k.padEnd(16)} ${v.args}`));
  }
  if (usesLocalDb() && !(await portOpen(LOCAL_DB_PORT))) throw new Error("OpenSeeker isn't running. Start it with `npm start` (leave it running in the background), then retry.");
  const { db, pg } = await import("../src/db/client");
  void db;
  try {
    if (cmd === "do" && args[0] === "setup") { const { setupAccount } = await import("../src/lib/services/account"); return out(await setupAccount(jsonArg(args[1]))); }
    if (cmd === "sql") { const { readOnlySql } = await import("../src/lib/services/read"); return out(await readOnlySql(args.join(" "))); }
    const { localUser } = await import("../src/lib/services/account");
    const u = await localUser();
    if (!u) throw new Error("No account yet: onboard the user first (http://localhost:3210/onboarding, or do setup '{\"name\":\"…\",\"email\":\"…\"}')");
    const { brief, list, show } = await import("../src/lib/services/read");
    const { runAction } = await import("../src/lib/services/registry");
    const { searchLog } = await import("../src/lib/services/log");
    switch (cmd) {
      case "brief": return out(await brief(u.id));
      case "list": { const [resource, ...p] = args; return out(await list(u.id, resource, kv(p), Number(flags.limit ?? 50))); }
      case "show": return out(await show(u.id, args[0], args[1]));
      case "log": { const f = logFilter(); return out(await searchLog(u.id, { ...f, from: f.from ? new Date(f.from) : undefined, to: f.to ? new Date(f.to) : undefined })); }
      case "do": return out((await runAction("agent", u.id, args[0], jsonArg(args[1]), "cli")) ?? { ok: true });
      default: return usage();
    }
  } finally { await pg.end({ timeout: 2 }).catch(() => {}); }
}

// Exit explicitly: a shared Chromium (PDF rendering) would otherwise keep the process alive.
/** A short, readable error: the database's own reason first (Drizzle wraps it), never a page of query parameters. */
function explain(e: unknown): string {
  const err = e as { message?: string; cause?: { message?: string; detail?: string } };
  const msg = String(err?.message ?? e);
  if (err?.cause?.message) return `${err.cause.message}${err.cause.detail ? ` (${err.cause.detail})` : ""}  [in: ${msg.replace(/\s+/g, " ").slice(0, 120)}…]`;
  return msg.length > 600 ? msg.slice(0, 600) + "…" : msg;
}
main().then(() => setTimeout(() => process.exit(0), 100)).catch((e) => { console.error("ERROR:", explain(e)); setTimeout(() => process.exit(1), 100); });
