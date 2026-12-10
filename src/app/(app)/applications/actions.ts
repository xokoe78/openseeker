"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { addJobByUrl, addNote, forceApply, setStatus } from "@/lib/services/records";
import { prepareNow, queueApply } from "@/lib/services/pipeline";
import { applyToApplication } from "@/lib/apply/engine";
import { me, str } from "../_lib";

const done = (id?: string | null) => { revalidatePath("/", "layout"); if (id) revalidatePath(`/applications/${id}`); };
export type ActionState = { ok: boolean; message: string } | null;

async function own(uid: string, id: string) {
  const [a] = await db.select({ id: schema.applications.id }).from(schema.applications).where(and(eq(schema.applications.id, id), eq(schema.applications.userId, uid)));
  if (!a) throw new Error("Application not found");
  return a.id;
}

export async function applyAnyway(f: FormData) {
  const { uid, actor } = await me();
  await forceApply(actor, uid, str(f, "id")!);
  done(str(f, "id"));
}

export async function skip(f: FormData) {
  const { uid, actor } = await me();
  await setStatus(actor, uid, str(f, "id")!, "skipped", str(f, "reason") ?? "skipped by you");
  done(str(f, "id"));
}

export async function sendNow(f: FormData) {
  const { uid, actor } = await me();
  await queueApply(actor, uid, str(f, "id")!);
  done(str(f, "id"));
}

export async function rebuild(prev: ActionState, f: FormData): Promise<ActionState> {
  const { uid, actor } = await me();
  const id = str(f, "id")!;
  try { await prepareNow(actor, uid, id); done(id); return { ok: true, message: "Materials rebuilt." }; }
  catch (e) { return { ok: false, message: e instanceof Error ? e.message : String(e) }; }
}

export async function testFill(prev: ActionState, f: FormData): Promise<ActionState> {
  const { uid, actor } = await me();
  const id = await own(uid, str(f, "id")!);
  try {
    const r = await applyToApplication(id, { dryRun: true, actor });
    done(id);
    return { ok: r.outcome === "dry_run", message: `${r.outcome}: ${r.detail}` };
  } catch (e) { return { ok: false, message: e instanceof Error ? e.message : String(e) }; }
}

export async function markApplied(f: FormData) {
  const { uid, actor } = await me();
  await setStatus(actor, uid, str(f, "id")!, "applied", "applied by you", { method: "manual", appliedAt: new Date() });
  await db.update(schema.tasks).set({ status: "done", doneAt: new Date(), result: "applied by the user" })
    .where(and(eq(schema.tasks.userId, uid), eq(schema.tasks.applicationId, str(f, "id")!), eq(schema.tasks.kind, "apply_manually"), eq(schema.tasks.status, "todo")));
  done(str(f, "id"));
}

export async function changeStatus(f: FormData) {
  const { uid, actor } = await me();
  const status = str(f, "status")!;
  await setStatus(actor, uid, str(f, "id")!, status, str(f, "reason") ?? "changed by you", status === "applied" ? { appliedAt: new Date() } : {});
  done(str(f, "id"));
}

export async function saveNote(f: FormData) {
  const { uid, actor } = await me();
  const note = str(f, "note");
  if (note) await addNote(actor, uid, str(f, "id")!, note);
  done(str(f, "id"));
}

export async function addJob(f: FormData) {
  const { uid, actor } = await me();
  const url = str(f, "url"), title = str(f, "title"), company = str(f, "company");
  if (!url || !title || !company) throw new Error("Link, title and company are required");
  const row = await addJobByUrl(actor, uid, { url, title, company, description: str(f, "description") ?? undefined, location: str(f, "location") ?? undefined, workplace: str(f, "workplace") ?? undefined });
  done();
  redirect(row ? `/applications/${row.id}` : "/jobs");
}
