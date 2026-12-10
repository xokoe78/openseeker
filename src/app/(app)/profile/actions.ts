"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ResumeData } from "@/db/schema";
import { updateProfile, uploadResume } from "@/lib/services/profile";
import { addAnswer, answerQuestion, deleteAnswer } from "@/lib/services/records";
import { bool, me, str } from "../_lib";

type State = { ok: boolean; message: string } | null;
const tri = (v: string | null) => (v === "yes" ? true : v === "no" ? false : null);

export async function saveDetails(f: FormData) {
  const { uid, actor } = await me();
  await updateProfile(actor, uid, {
    firstName: str(f, "firstName"), lastName: str(f, "lastName"), email: str(f, "email"), phone: str(f, "phone"),
    city: str(f, "city"), postcode: str(f, "postcode")?.toUpperCase() ?? null, country: str(f, "country"),
    linkedinUrl: str(f, "linkedinUrl"), githubUrl: str(f, "githubUrl"), portfolioUrl: str(f, "portfolioUrl"), headline: str(f, "headline"),
    rightToWork: str(f, "rightToWork"), needsSponsorship: tri(str(f, "needsSponsorship")), noticePeriod: str(f, "noticePeriod"),
    availableFrom: str(f, "availableFrom"), salaryExpectation: str(f, "salaryExpectation"), dayRate: str(f, "dayRate"),
    permanentOk: bool(f, "permanentOk"), contractOk: bool(f, "contractOk"), tempOk: bool(f, "tempOk"), extraFacts: str(f, "extraFacts"),
  });
  revalidatePath("/", "layout");
  redirect("/profile?saved=details");
}

export async function saveEeo(f: FormData) {
  const { uid, actor } = await me();
  const eeo: Record<string, string> = {};
  for (const k of ["gender", "ethnicity", "disability", "veteran", "sexualOrientation", "pronouns"]) { const v = str(f, k); if (v) eeo[k] = v; }
  await updateProfile(actor, uid, { eeo });
  revalidatePath("/profile");
  redirect("/profile?saved=eeo#eeo");
}

export async function upload(prev: State, f: FormData): Promise<State> {
  const { uid, actor } = await me();
  const file = f.get("file");
  if (!(file instanceof File) || !file.size) return { ok: false, message: "Choose a PDF or Word file." };
  if (file.size > 10 * 1024 * 1024) return { ok: false, message: "Max 10 MB." };
  if (!/\.(pdf|docx|txt|md)$/i.test(file.name)) return { ok: false, message: "PDF, DOCX or text only." };
  try {
    const r = await uploadResume(actor, uid, { filename: file.name, mimeType: file.type || "application/octet-stream", data: Buffer.from(await file.arrayBuffer()) });
    revalidatePath("/", "layout");
    return r.parsed ? { ok: true, message: "Resume read and structured. Check it below." } : { ok: false, message: r.text ? "Saved, but structuring it failed: try again, or edit the JSON below." : "Saved, but its text couldn't be read (scanned PDF?). Try a Word file." };
  } catch (e) { return { ok: false, message: e instanceof Error ? e.message : String(e) }; }
}

export async function saveResumeJson(prev: State, f: FormData): Promise<State> {
  const { uid, actor } = await me();
  try {
    const r = JSON.parse(str(f, "json") ?? "") as ResumeData;
    if (!r || typeof r.name !== "string" || !Array.isArray(r.experience) || !Array.isArray(r.education) || !Array.isArray(r.skills)) throw new Error("Needs name, experience[], education[] and skills[]");
    for (const e of r.experience) if (typeof e.title !== "string" || typeof e.company !== "string" || !Array.isArray(e.bullets)) throw new Error("Each experience needs title, company, start, end, bullets[]");
    await updateProfile(actor, uid, { resume: r });
    revalidatePath("/profile");
    return { ok: true, message: "Resume saved." };
  } catch (e) { return { ok: false, message: `Not saved: ${e instanceof Error ? e.message : String(e)}` }; }
}

export async function answer(f: FormData) {
  const { uid, actor } = await me();
  const a = str(f, "answer");
  if (a) await answerQuestion(actor, uid, str(f, "id")!, a);
  revalidatePath("/", "layout");
}

export async function newAnswer(f: FormData) {
  const { uid, actor } = await me();
  const q = str(f, "question"), a = str(f, "answer");
  if (q && a) await addAnswer(actor, uid, q, a);
  revalidatePath("/profile");
}

export async function removeAnswer(f: FormData) {
  const { uid, actor } = await me();
  await deleteAnswer(actor, uid, str(f, "id")!);
  revalidatePath("/profile");
}
