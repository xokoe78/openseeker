// Imported first by every script so DATABASE_URL etc. exist before the DB client is created.
import { config } from "dotenv";
import { fileURLToPath } from "node:url";
config({ path: fileURLToPath(new URL("../.env", import.meta.url)), quiet: true });
