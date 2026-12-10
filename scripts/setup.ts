/**
 * One-time setup (about 2-5 minutes, mostly downloads): run `npm install` first, then `npm run setup`.
 *  1. .env with the local database settings (a random password; never overwritten)
 *  2. Chromium for Playwright (fills forms, renders CV PDFs)
 *  3. The local database: created, schema, company boards
 *  4. Production build of the dashboard
 * Then: `npm start` (leave it running) and open http://localhost:3210
 */
import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ROOT, LOCAL_DB_PORT } from "./db";

const step = (s: string) => console.log(`\n▶ ${s}`);
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 20 || (major === 20 && minor < 9)) { console.error(`Node.js 20.9 or newer is needed (you have ${process.versions.node}). Install it from https://nodejs.org`); process.exit(1); }

async function main() {
const envFile = path.join(ROOT, ".env");
if (!existsSync(envFile)) {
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
console.log("\n✔ Setup done. Start OpenSeeker with:  npm start   (leave it running), then open http://localhost:3210\n");
}

main().catch((e) => { console.error("\n✖ Setup failed:", e?.message ?? e); process.exit(1); });
