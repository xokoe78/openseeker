import "server-only";
import { requireUser } from "@/lib/auth";

/** The signed-in user + the actor string for the log. Every UI read/write is scoped by `uid`. */
export async function me() {
  const u = await requireUser();
  return { u, uid: u.id, actor: `user:${u.id}` };
}

export const str = (f: FormData, k: string) => { const v = f.get(k); return typeof v === "string" && v.trim() !== "" ? v.trim() : null; };
export const num = (f: FormData, k: string) => { const v = str(f, k); if (v == null) return null; const n = Number(v.replace(/[£$,\s]/g, "")); return Number.isFinite(n) ? Math.round(n) : null; };
export const bool = (f: FormData, k: string) => { const v = f.get(k); return v === "on" || v === "1" || v === "true"; };
/** Comma- or line-separated list. */
export const list = (f: FormData, k: string) => (str(f, k) ?? "").split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
export const all = (f: FormData, k: string) => f.getAll(k).map(String).filter(Boolean);
