import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { Card, Empty, Icon, PageHeader } from "@/components/ui";
import { day } from "@/lib/format";
import { Submit } from "@/components/submit";
import { add, addMany, remove } from "./actions";
import { me } from "../_lib";

export default async function Blocklist() {
  const { uid } = await me();
  const rows = await db.select().from(schema.blocklist).where(eq(schema.blocklist.userId, uid)).orderBy(asc(schema.blocklist.name));
  return (
    <>
      <PageHeader icon="Ban" title="Blocklist" count={rows.length} />
      <p className="-mt-2 mb-4 text-xs text-muted">We never apply to these companies, whatever the fit. Matched on the name (and the website domain if you give it).</p>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card pad={false} className="lg:col-span-2">
          {rows.length ? (
            <div className="relative overflow-x-auto"><table className="w-full text-sm">
              <thead><tr><th className="th">Company</th><th className="th">Domain</th><th className="th">Reason</th><th className="th">Added</th><th className="th"><span className="sr-only">Remove</span></th></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.id} className="row">
                  <td className="td font-medium">{r.name}</td><td className="td text-xs text-muted">{r.domain ?? "—"}</td>
                  <td className="td text-xs text-muted">{r.reason ?? ""}</td><td className="td text-xs text-faint">{day(r.createdAt)}</td>
                  <td className="td text-right"><form action={remove}><input type="hidden" name="id" value={r.id} /><button className="btn btn-ghost btn-sm" aria-label={`Unblock ${r.name}`}><Icon name="X" size={13} /></button></form></td>
                </tr>
              ))}</tbody>
            </table></div>
          ) : <Empty icon="Ban" title="No blocked companies" />}
        </Card>
        <div className="space-y-5">
          <Card title="Add a company" icon="Plus">
            <form action={add} className="space-y-3">
              <label className="block"><span className="label">Company name</span><input name="name" required className="input" /></label>
              <label className="block"><span className="label">Website domain (optional)</span><input name="domain" placeholder="example.com" className="input" /></label>
              <label className="block"><span className="label">Reason (optional)</span><input name="reason" className="input" /></label>
              <Submit className="btn-primary" icon="Ban">Block</Submit>
            </form>
          </Card>
          <Card title="Add many" icon="ListPlus">
            <form action={addMany} className="space-y-3">
              <label className="block"><span className="label">One per line: name, or name, domain</span><textarea name="names" className="input min-h-32" placeholder={"Acme Ltd\nGlobex, globex.com"} /></label>
              <Submit icon="Ban">Block all</Submit>
            </form>
          </Card>
        </div>
      </div>
    </>
  );
}
