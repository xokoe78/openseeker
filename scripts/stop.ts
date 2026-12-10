/**
 * `npm run stop`: stops OpenSeeker (dashboard, worker and the built-in database), even when the terminal that
 * started it is gone (e.g. an agent ran `npm start` in the background).
 */
import "./env";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { DB_DIR, RUN_FILE, pgBin, portOpen, usesLocalDb } from "./db";

function kill(pid: number) {
  try {
    if (process.platform === "win32") execFileSync("taskkill", ["/pid", String(pid), "/t", "/f"], { stdio: "ignore" });
    else process.kill(pid, "SIGTERM");
    return true;
  } catch { return false; }
}

async function main() {
  let stopped = false;
  if (existsSync(RUN_FILE)) {
    const run = JSON.parse(readFileSync(RUN_FILE, "utf8")) as { pid: number; children: number[] };
    for (const pid of [...run.children, run.pid]) stopped = kill(pid) || stopped;
    rmSync(RUN_FILE, { force: true });
  }
  if (usesLocalDb() && existsSync(path.join(DB_DIR, "postmaster.pid"))) {
    try { execFileSync(pgBin("pg_ctl"), ["stop", "-D", DB_DIR, "-m", "fast", "-w"], { stdio: "ignore" }); stopped = true; } catch { /* already stopped */ }
  }
  const port = Number(process.env.PORT ?? 3210);
  if (await portOpen(port)) console.log(`Something still answers on port ${port}: close the terminal running OpenSeeker.`);
  else console.log(stopped ? "OpenSeeker stopped." : "OpenSeeker wasn't running.");
}

main().catch((e) => { console.error("Could not stop OpenSeeker:", e?.message ?? e); process.exit(1); });
