"use server";
import { revalidatePath } from "next/cache";
import { completeTask, createTask } from "@/lib/services/records";
import { me, str } from "../_lib";

export async function finish(f: FormData) {
  const { uid, actor } = await me();
  await completeTask(actor, uid, str(f, "id")!, str(f, "result"), str(f, "drop") === "1" ? "cancelled" : "done");
  revalidatePath("/", "layout");
}

export async function add(f: FormData) {
  const { uid, actor } = await me();
  const title = str(f, "title");
  if (title) await createTask(actor, uid, { title, description: str(f, "description"), assignee: str(f, "assignee") === "agent" ? "agent" : "human" });
  revalidatePath("/", "layout");
}
