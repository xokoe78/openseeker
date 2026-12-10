import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { currentUser } from "@/lib/auth";
import { resumePdf } from "@/lib/render";
import { baseResume, getProfile } from "@/lib/services/profile";
import { withContact } from "@/lib/services/tailor";

export const dynamic = "force-dynamic";

/** A search's base CV as a PDF (what tailoring starts from), with the contact line from the profile. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await currentUser();
  if (!u) return new Response("Unauthorised", { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const [s] = await db.select({ name: schema.searches.name }).from(schema.searches).where(and(eq(schema.searches.id, id), eq(schema.searches.userId, u.id)));
  if (!s) return new Response("Not found", { status: 404 });
  const r = await baseResume(u.id, id);
  if (!r) return new Response("This search has no base CV yet", { status: 404 });
  const { pdf } = await resumePdf(withContact(r, await getProfile(u.id)));
  return new Response(new Uint8Array(pdf), {
    headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="Base CV - ${s.name.replace(/[^\w &()-]+/g, "")}.pdf"`, "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
}
