import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { currentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** A user's own file (CV, cover letter, screenshot). Inline for PDFs and images, download with ?download=1. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await currentUser();
  if (!u) return new Response("Unauthorised", { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const [d] = await db.select().from(schema.documents).where(and(eq(schema.documents.id, id), eq(schema.documents.userId, u.id)));
  if (!d) return new Response("Not found", { status: 404 });
  const inline = !new URL(req.url).searchParams.has("download") && /^(application\/pdf|image\/)/.test(d.mimeType);
  return new Response(new Uint8Array(d.data), {
    headers: {
      "content-type": d.mimeType,
      "content-length": String(d.size),
      "content-disposition": `${inline ? "inline" : "attachment"}; filename="${d.filename.replace(/"/g, "")}"`,
      "cache-control": "private, max-age=300",
      "x-content-type-options": "nosniff",
    },
  });
}
