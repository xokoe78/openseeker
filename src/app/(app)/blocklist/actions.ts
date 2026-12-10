"use server";
import { revalidatePath } from "next/cache";
import { blockCompany, unblockCompany } from "@/lib/services/records";
import { me, str } from "../_lib";

export async function add(f: FormData) {
  const { uid, actor } = await me();
  const name = str(f, "name");
  if (name) await blockCompany(actor, uid, { name, domain: str(f, "domain"), reason: str(f, "reason") });
  revalidatePath("/blocklist");
}

export async function addMany(f: FormData) {
  const { uid, actor } = await me();
  const lines = (str(f, "names") ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 500);
  for (const l of lines) {
    const [name, domain] = l.split(/[,;\t]/).map((x) => x.trim());
    if (name) await blockCompany(actor, uid, { name, domain: domain || null, reason: str(f, "reason") });
  }
  revalidatePath("/blocklist");
}

export async function remove(f: FormData) {
  const { uid, actor } = await me();
  await unblockCompany(actor, uid, str(f, "id")!);
  revalidatePath("/blocklist");
}
