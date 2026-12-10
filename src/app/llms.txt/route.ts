import { readFile } from "node:fs/promises";
import path from "node:path";

/** The agent runbook (llms.txt at the repo root), also served by the running dashboard. */
export async function GET() {
  const text = await readFile(path.join(process.cwd(), "llms.txt"), "utf8");
  return new Response(text, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
