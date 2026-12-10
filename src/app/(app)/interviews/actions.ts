"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { saveInterview } from "@/lib/services/records";
import { fromLocalInput } from "@/lib/time";
import { userTz } from "@/lib/services/profile";
import { me, num, str } from "../_lib";

export async function save(f: FormData) {
  const { uid, actor } = await me();
  const appId = str(f, "applicationId");
  if (appId) {
    const [a] = await db.select({ id: schema.applications.id }).from(schema.applications).where(and(eq(schema.applications.id, appId), eq(schema.applications.userId, uid)));
    if (!a) throw new Error("Application not found");
  }
  const start = fromLocalInput(str(f, "startAt"), await userTz(uid));
  const mins = num(f, "duration") ?? 45;
  await saveInterview(actor, uid, str(f, "id"), {
    title: str(f, "title") ?? "Interview", kind: str(f, "kind") ?? "interview", applicationId: appId,
    startAt: start, endAt: start ? new Date(start.getTime() + mins * 60_000) : null,
    location: str(f, "location"), joinUrl: str(f, "joinUrl"), withWhom: str(f, "withWhom"), prep: str(f, "prep"), notes: str(f, "notes"),
    status: str(f, "status") ?? (start ? "scheduled" : "to_schedule"),
  });
  revalidatePath("/", "layout");
  redirect("/interviews");
}
