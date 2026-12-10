"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { deleteSearch, saveSearch } from "@/lib/services/records";
import { previewSearch, runSearchNow } from "@/lib/services/pipeline";
import { baseResume, uploadResume } from "@/lib/services/profile";
import type { ResumeData } from "@/db/schema";
import { all, bool, list, me, num, str } from "../_lib";

type State = { ok: boolean; message: string } | null;

export async function save(f: FormData) {
  const { uid, actor } = await me();
  const id = str(f, "id");
  const row = await saveSearch(actor, uid, id, {
    name: str(f, "name") ?? "Untitled search", priority: num(f, "priority") ?? 1, active: bool(f, "active"),
    titles: list(f, "titles"), excludeTitles: list(f, "excludeTitles"), mustMention: list(f, "mustMention"), excludeMentions: list(f, "excludeMentions"),
    workplace: all(f, "workplace"), locations: list(f, "locations"), country: (str(f, "country") ?? "US").toUpperCase(),
    maxCommuteMin: num(f, "maxCommuteMin"), minSalary: num(f, "minSalary"), minDayRate: num(f, "minDayRate"), minScore: num(f, "minScore"),
    employment: all(f, "employment"), seniority: list(f, "seniority"),
    maxAgeDays: Math.min(90, Math.max(0, num(f, "maxAgeDays") ?? 30)), perRun: Math.min(200, Math.max(1, num(f, "perRun") ?? 40)),
    notes: str(f, "notes"),
  });
  revalidatePath("/searches");
  if (!id) redirect(`/searches/${row.id}?saved=1`);
}

export async function toggle(f: FormData) {
  const { uid, actor } = await me();
  await saveSearch(actor, uid, str(f, "id"), { active: str(f, "active") === "1" });
  revalidatePath("/searches");
}

export async function remove(f: FormData) {
  const { uid, actor } = await me();
  await deleteSearch(actor, uid, str(f, "id")!);
  revalidatePath("/searches");
  redirect("/searches");
}

export async function preview(prev: State, f: FormData): Promise<State> {
  const { uid } = await me();
  try {
    const r = await previewSearch(uid, str(f, "id")!);
    return { ok: true, message: `${r.available ?? "?"} jobs right now (${r.source}).${r.sample.length ? " Sample: " + r.sample.slice(0, 8).join(" | ") : ""}` };
  } catch (e) { return { ok: false, message: e instanceof Error ? e.message : String(e) }; }
}

export async function runNow(prev: State, f: FormData): Promise<State> {
  const { uid, actor } = await me();
  try {
    const r = await runSearchNow(actor, uid, str(f, "id")!);
    revalidatePath("/", "layout");
    const feed = !r.feed ? "" : "error" in r.feed ? ` Feed: ${r.feed.error}.` : ` Feed: ${r.feed.fetched} jobs (${r.feed.newJobs} new).`;
    return { ok: true, message: `Company boards: ${r.boards.boards} read, ${r.boards.newJobs} new jobs.${feed} ${r.matched} matched to you, ${r.skipped} skipped by your rules.` };
  } catch (e) { return { ok: false, message: e instanceof Error ? e.message : String(e) }; }
}

/* ---------- Base CV of a search (each search has its own copy, editable per search) ---------- */

const lines = (f: FormData, k: string) => (str(f, k) ?? "").split(/\r?\n/).map((s) => s.replace(/^\s*[•\-*]\s*/, "").trim()).filter(Boolean);

/** Read the structured CV editor back into a ResumeData. Roles are fields role.<i>.title etc.; a ticked role.<i>.remove drops it. */
function cvFromForm(f: FormData, base: ResumeData | null): ResumeData {
  const experience: ResumeData["experience"] = [];
  for (let i = 0; f.has(`role.${i}.title`); i++) {
    if (f.get(`role.${i}.remove`)) continue;
    const title = str(f, `role.${i}.title`), company = str(f, `role.${i}.company`);
    if (!title && !company) continue;
    experience.push({ title: title ?? "", company: company ?? "", location: str(f, `role.${i}.location`) ?? undefined, start: str(f, `role.${i}.start`) ?? "", end: str(f, `role.${i}.end`) ?? "", bullets: lines(f, `role.${i}.bullets`) });
  }
  const skills = lines(f, "skills").map((l) => { const [g, ...rest] = l.split(":"); return rest.length ? { group: g.trim(), items: rest.join(":").split(/[·,;]/).map((s) => s.trim()).filter(Boolean) } : { group: "Skills", items: g.split(/[·,;]/).map((s) => s.trim()).filter(Boolean) }; }).filter((g) => g.items.length);
  const education = lines(f, "education").map((l) => { const [q, inst, end] = l.split("|").map((s) => s.trim()); return { qualification: q ?? "", institution: inst ?? "", ...(end ? { end } : {}) }; });
  return {
    ...(base ?? {}), name: base?.name ?? "", headline: str(f, "headline") ?? undefined, summary: str(f, "summary") ?? undefined,
    clients: lines(f, "clients"), links: lines(f, "links"), experience, skills, education, certifications: lines(f, "certifications"),
  };
}

export async function saveCv(prev: State, f: FormData): Promise<State> {
  const { uid, actor } = await me();
  const id = str(f, "id")!;
  try {
    const cv = cvFromForm(f, await baseResume(uid, id));
    if (!cv.experience.length) throw new Error("the CV needs at least one role");
    await saveSearch(actor, uid, id, { resume: cv });
    revalidatePath(`/searches/${id}`);
    return { ok: true, message: "Base CV saved. New tailored CVs for this search start from it." };
  } catch (e) { return { ok: false, message: `Not saved: ${e instanceof Error ? e.message : String(e)}` }; }
}

export async function uploadCv(prev: State, f: FormData): Promise<State> {
  const { uid, actor } = await me();
  const id = str(f, "id")!;
  const file = f.get("file");
  if (!(file instanceof File) || !file.size) return { ok: false, message: "Choose a PDF or Word file." };
  if (file.size > 10 * 1024 * 1024) return { ok: false, message: "Max 10 MB." };
  if (!/\.(pdf|docx|txt|md)$/i.test(file.name)) return { ok: false, message: "PDF, DOCX or text only." };
  try {
    const r = await uploadResume(actor, uid, { filename: file.name, mimeType: file.type || "application/octet-stream", data: Buffer.from(await file.arrayBuffer()) }, id);
    revalidatePath(`/searches/${id}`);
    return r.parsed ? { ok: true, message: "CV read and set as this search's base CV. Check it below." } : { ok: false, message: "The file was saved but couldn't be read into a CV: try a Word file." };
  } catch (e) { return { ok: false, message: e instanceof Error ? e.message : String(e) }; }
}

export async function copyCv(prev: State, f: FormData): Promise<State> {
  const { uid, actor } = await me();
  const id = str(f, "id")!, from = str(f, "from");
  if (!from) return { ok: false, message: "Pick a search to copy from." };
  const cv = await baseResume(uid, from);
  if (!cv) return { ok: false, message: "That search has no base CV." };
  await saveSearch(actor, uid, id, { resume: cv });
  revalidatePath(`/searches/${id}`);
  return { ok: true, message: "Copied. Edit it below." };
}
