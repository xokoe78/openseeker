// DB client usable from Next.js server code AND from scripts (CLI, worker).
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const g = globalThis as unknown as { __pg?: ReturnType<typeof postgres> };
export const pg = g.__pg ?? postgres(process.env.DATABASE_URL!, { max: 5, prepare: false, onnotice: () => {} });
if (process.env.NODE_ENV !== "production") g.__pg = pg;

export const db = drizzle(pg, { schema });
export { schema };
