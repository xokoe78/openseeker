"use server";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { setEmailKind, type EmailKind } from "@/lib/services/inbox";
import { me, str } from "../_lib";

export async function correct(f: FormData) {
  const { uid, actor } = await me();
  const app = str(f, "applicationId");
  await setEmailKind(actor, uid, str(f, "id")!, str(f, "kind") as EmailKind, app === "none" ? null : app ?? undefined);
  revalidatePath("/", "layout");
}

export async function handled(f: FormData) {
  const { uid } = await me();
  await db.update(schema.emails).set({ handledAt: new Date() }).where(and(eq(schema.emails.id, str(f, "id")!), eq(schema.emails.userId, uid)));
  revalidatePath("/", "layout");
}
