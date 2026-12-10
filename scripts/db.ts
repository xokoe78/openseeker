/**
 * The local database: a real Postgres that runs inside the project folder (./data/db), started and stopped by
 * `npm start`. Nothing to install. To use your own Postgres instead, point DATABASE_URL at it in .env.
 */
import { existsSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DB_DIR = path.join(ROOT, "data", "db");
export const LOCAL_DB_PORT = 54329;
/** Written by `npm start` (its process ids), read by `npm run stop`. */
export const RUN_FILE = path.join(ROOT, "data", "running.json");
/** The Postgres programs shipped by embedded-postgres for this computer. */
export const pgBin = (name: string) => path.join(ROOT, "node_modules", "@embedded-postgres", `${process.platform === "win32" ? "windows" : process.platform}-${process.arch}`, "native", "bin", process.platform === "win32" ? `${name}.exe` : name);

/** DATABASE_URL points at the built-in database (not a Postgres of the user's own). */
export const usesLocalDb = () => !process.env.DATABASE_URL || new URL(process.env.DATABASE_URL).port === String(LOCAL_DB_PORT);

export const portOpen = (port: number, host = "127.0.0.1") => new Promise<boolean>((resolve) => {
  const s = net.connect({ port, host });
  s.once("connect", () => { s.end(); resolve(true); });
  s.once("error", () => resolve(false));
  s.setTimeout(1500, () => { s.destroy(); resolve(false); });
});

/** Start the built-in Postgres (creating it on first run). Returns a stop function, or null if it was already running. */
export async function startLocalDb(): Promise<(() => Promise<void>) | null> {
  if (await portOpen(LOCAL_DB_PORT)) return null;
  const url = new URL(process.env.DATABASE_URL!);
  const { default: EmbeddedPostgres } = await import("embedded-postgres");
  const pg = new EmbeddedPostgres({
    databaseDir: DB_DIR, user: decodeURIComponent(url.username), password: decodeURIComponent(url.password), port: LOCAL_DB_PORT, persistent: true,
    // UTF-8 whatever the computer's language (Windows would otherwise pick its code page and reject emoji in job ads).
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: () => {}, onError: (m) => { const s = String(m); if (/FATAL|PANIC/.test(s)) console.error("[database]", s.trim()); },
  });
  if (!existsSync(path.join(DB_DIR, "PG_VERSION"))) await pg.initialise();
  await pg.start();
  const name = url.pathname.replace(/^\//, "") || "openseeker";
  await pg.createDatabase(name).catch(() => {}); // already there
  await assertUtf8(url);
  return () => pg.stop();
}

/** Older installs may have a database in the Windows code page: say how to fix it instead of failing on the first emoji. */
async function assertUtf8(url: URL) {
  const { default: postgres } = await import("postgres");
  const sql = postgres(url.toString(), { max: 1, onnotice: () => {} });
  try {
    const [r] = await sql`select pg_encoding_to_char(encoding) as enc from pg_database where datname = current_database()`;
    if (r?.enc !== "UTF8") throw new Error(`The built-in database uses ${r?.enc}, not UTF-8. Stop OpenSeeker, delete the folder data/db (your OpenSeeker data) and run npm run setup again.`);
  } finally { await sql.end({ timeout: 2 }); }
}

/** Bring the schema up to date (SQL migrations in ./drizzle) and load new company boards. */
export async function migrateAndSeed() {
  const { migrate } = await import("drizzle-orm/postgres-js/migrator");
  const { db } = await import("../src/db/client");
  await migrate(db, { migrationsFolder: path.join(ROOT, "drizzle") });
  const { seedBoards } = await import("../src/lib/sources/boards");
  return { newBoards: await seedBoards() };
}
