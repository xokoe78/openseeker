/**
 * Files for the agent: the tailored CV (and cover letter) of an application written to disk, so the agent can upload
 * them in a form with its own browser tools. Folder: ./output/<Company>/ (git-ignored).
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { FORM_RULES } from "@/lib/apply/answers";
import { candidateContext } from "./profile";

const safe = (s: string) => s.replace(/[^A-Za-z0-9 ._-]+/g, "").trim().slice(0, 60) || "job";

export async function exportDocs(userId: string, applicationId: string) {
  const [a] = await db.select().from(schema.applications).where(and(eq(schema.applications.id, applicationId), eq(schema.applications.userId, userId)));
  if (!a) throw new Error("Application not found");
  const ids = [a.resumeDocId, a.coverLetterDocId].filter((x): x is string => !!x);
  if (!ids.length) throw new Error("No CV built yet for this application: run do prepare first");
  const [j] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, a.jobId));
  const dir = path.join(process.cwd(), "output", safe(j.companyName));
  await mkdir(dir, { recursive: true });
  const docs = await db.select().from(schema.documents).where(and(inArray(schema.documents.id, ids), eq(schema.documents.userId, userId)));
  const files: Record<string, string> = {};
  for (const d of docs) {
    const file = path.join(dir, d.filename);
    await writeFile(file, d.data);
    files[d.kind === "resume" ? "cv" : d.kind] = file;
  }
  return { folder: dir, ...files, coverLetterText: a.coverLetter ?? null };
}

/** Everything the agent needs to fill an application form itself: where, the rules, the facts, the files. */
export async function formBrief(userId: string, applicationId: string) {
  const [a] = await db.select().from(schema.applications).where(and(eq(schema.applications.id, applicationId), eq(schema.applications.userId, userId)));
  if (!a) throw new Error("Application not found");
  const { resolveApplyTarget } = await import("@/lib/apply/engine");
  const target = await resolveApplyTarget(applicationId);
  const files = a.resumeDocId ? await exportDocs(userId, applicationId) : null;
  const [j] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, a.jobId));
  return {
    applicationId, job: `${j.title} at ${j.companyName}`, applyAt: target.url ?? j.url, platform: target.platform,
    rules: FORM_RULES + "\nUnknown required questions: stop, ask the user once, save the answer with do addAnswer, then continue. The user solves captchas and types passwords.",
    candidate: await candidateContext(userId, a.searchId), files: files ?? "No CV yet: run do prepare first",
    whenDone: `do setStatus {"id":"${applicationId}","status":"applied","method":"form"} and save the answers you gave with do addNote.`,
  };
}
