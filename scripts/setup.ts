/**
 * One-time setup (about 2-5 minutes, mostly downloads): run `npm install` first, then `npm run setup`.
 *  1. .env with the local database settings (a random password; never overwritten)
 *  2. Chromium for Playwright (fills forms, renders CV PDFs)
 *  3. The local database: created, schema, company boards
 *  4. Production build of the dashboard
 *  5. First setup only: one anonymous "installed" message to openseeker.app (see countInstall below)
 * Then: `npm start` (leave it running) and open http://localhost:3210
 */
import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ROOT, LOCAL_DB_PORT } from "./db";

const step = (s: string) => console.log(`\n▶ ${s}`);
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 20 || (major === 20 && minor < 9)) { console.error(`Node.js 20.9 or newer is needed (you have ${process.versions.node}). Install it from https://nodejs.org`); process.exit(1); }

/**
 * Tells openseeker.app that one more setup finished: the OpenSeeker version, the system (win32, darwin, linux) and
 * the link the setup came from (--ref, if any). Nothing about you, your computer or your job search, and no ID.
 * Switch it off with OPENSEEKER_NO_COUNT=1 or DO_NOT_TRACK=1. It never blocks or fails the setup.
 */
async function countInstall() {
  if (process.env.OPENSEEKER_NO_COUNT || process.env.DO_NOT_TRACK || process.env.CI) return;
  const ref = process.argv.find((a) => a.startsWith("--ref="))?.slice(6).replace(/[^a-z0-9_-]/gi, "").slice(0, 40);
  const { version } = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as { version: string };
  const site = (process.env.OPENSEEKER_FEED_URL ?? "https://openseeker.app/api/feed").replace(/\/feed\/?$/, "");
  console.log("\nCounting this install (version and system only, nothing about you; OPENSEEKER_NO_COUNT=1 switches it off)");
  try { await fetch(`${site}/installed`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version, os: process.platform, ref }), signal: AbortSignal.timeout(5000) }); } catch { /* offline: not counted */ }
}

async function main() {
const envFile = path.join(ROOT, ".env");
const firstTime = !existsSync(envFile);
if (firstTime) {
  step("Writing .env (local settings, never shared)");
  writeFileSync(envFile, [
    "# OpenSeeker local settings. This file stays on your computer (git-ignored).",
    `DATABASE_URL=postgres://openseeker:${randomBytes(18).toString("hex")}@127.0.0.1:${LOCAL_DB_PORT}/openseeker`,
    "PORT=3210",
    "# Optional autopilot: with an Anthropic API key the app also checks fit, tailors and fills forms on its own, 24/7.",
    "# ANTHROPIC_API_KEY=",
    "# Optional: the OpenSeeker Feed key can also be set here instead of in Settings.",
    "# OPENSEEKER_FEED_KEY=",
    "",
  ].join("\n"));
} else step(".env already there: kept");

await import("./env");
const { startLocalDb, migrateAndSeed, usesLocalDb } = await import("./db");

step("Installing Chromium for Playwright (form filling and CV PDFs)");
execSync("npx playwright install chromium", { stdio: "inherit", cwd: ROOT });

step(usesLocalDb() ? "Creating the local database (./data/db)" : "Using your own Postgres (DATABASE_URL)");
const stop = usesLocalDb() ? await startLocalDb() : null;
const r = await migrateAndSeed();
console.log(`  schema up to date, ${r.newBoards} company boards loaded`);
const { pg } = await import("../src/db/client");
await pg.end();
if (stop) await stop();

if (!process.argv.includes("--no-build")) {
  step("Building the dashboard");
  execSync("npx next build", { stdio: "inherit", cwd: ROOT });
}
if (firstTime) await countInstall();
console.log("\n✔ Setup done. Start OpenSeeker with:  npm start   (leave it running), then open http://localhost:3210\n");
}

main().catch((e) => { console.error("\n✖ Setup failed:", e?.message ?? e); process.exit(1); });
