/**
 * `npm start`: the local database and the dashboard (http://localhost:3210, this computer only).
 * With ANTHROPIC_API_KEY (autopilot) it also runs the worker, which searches, checks fit and applies around the clock.
 * Without it (agent mode) there is no worker: your agent runs `do tick` at the start of each session.
 * Ctrl+C (or `npm run stop` from another terminal) stops everything. `--dev` runs the dashboard in development mode (hot reload).
 */
import "./env";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ROOT, RUN_FILE, migrateAndSeed, portOpen, startLocalDb, usesLocalDb } from "./db";

const dev = process.argv.includes("--dev");
const port = process.env.PORT ?? "3210";
if (!process.env.DATABASE_URL) { console.error("No .env yet: run `npm run setup` first."); process.exit(1); }
if (!dev && !existsSync(path.join(ROOT, ".next", "BUILD_ID"))) { console.error("The dashboard isn't built yet: run `npm run setup` (or `npm run build`)."); process.exit(1); }

async function main() {
if (await portOpen(Number(port))) { console.log(`OpenSeeker is already running: http://localhost:${port}   (npm run stop to stop it)`); return; }
const stopDb = usesLocalDb() ? await startLocalDb() : null;
await migrateAndSeed();

const children: ChildProcess[] = [];
let stopping = false;
async function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const c of children) c.kill();
  rmSync(RUN_FILE, { force: true });
  const { pg } = await import("../src/db/client");
  await pg.end({ timeout: 2 }).catch(() => {});
  if (stopDb) await stopDb().catch(() => {});
  process.exitCode = code; // exits on its own once everything is closed
  setTimeout(() => process.exit(code), 5000).unref();
}
const run = (name: string, args: string[]) => {
  const p = spawn(process.execPath, args, { stdio: "inherit", env: { ...process.env, PORT: port }, cwd: ROOT });
  p.on("exit", (code) => { if (!stopping) { console.error(`${name} stopped (${code}): stopping OpenSeeker`); void shutdown(code ?? 1); } });
  children.push(p);
};
const nextBin = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");
run("dashboard", [nextBin, dev ? "dev" : "start", "-H", "127.0.0.1", "-p", port]);
const autopilot = !!process.env.ANTHROPIC_API_KEY;
if (autopilot) run("worker", [path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs"), path.join(ROOT, "scripts", "worker.ts")]);
writeFileSync(RUN_FILE, JSON.stringify({ pid: process.pid, children: children.map((c) => c.pid), port, startedAt: new Date().toISOString() }));
process.on("SIGINT", () => void shutdown(0));
process.on("SIGTERM", () => void shutdown(0));
console.log(`\nOpenSeeker is running: http://localhost:${port}   (Ctrl+C or npm run stop to stop it)`);
console.log(autopilot ? "Autopilot: the worker searches, checks fit and applies on its own.\n" : "Agent mode: no background worker. Your agent runs `npm run seeker -- do tick` at the start of each session.\n");
}

main().catch((e) => { console.error("OpenSeeker could not start:", e?.message ?? e); process.exit(1); });
