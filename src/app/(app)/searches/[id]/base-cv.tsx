import type { ResumeData } from "@/db/schema";
import { Card, Icon } from "@/components/ui";
import { ActionForm } from "@/components/action-form";
import { copyCv, saveCv, uploadCv } from "../actions";

/**
 * A search's base CV: what every tailored CV for this search starts from (tailoring rewords and reorders it, never adds
 * facts). Edited as plain fields: one bullet per line, skills as "Group: item, item".
 */
export function BaseCv({ id, cv, others }: { id: string; cv: ResumeData | null; others: { id: string; name: string }[] }) {
  const roles = [...(cv?.experience ?? []), { title: "", company: "", location: "", start: "", end: "", bullets: [] }];
  return (
    <Card title="Base CV for this search" icon="FileUser" action={cv && <a href={`/api/searches/${id}/cv`} target="_blank" rel="noreferrer" className="btn btn-sm"><Icon name="Eye" size={13} />Preview PDF</a>}>
      <p className="mb-4 text-xs text-muted">
        Every CV sent for this search starts from this one. Each job gets a tailored copy (reworded and reordered to the job, nothing invented); your contact line comes from Profile.
        Change it here to change what this search sends.
      </p>

      <div className="mb-5 grid gap-4 rounded-lg bg-surface-2 p-3 md:grid-cols-2">
        <ActionForm action={uploadCv} submitOnFile submitLabel={cv ? "Replace with a file" : "Upload a CV"} icon="Upload" buttonClass="btn" pendingText="Reading the CV (up to a minute)…">
          <input type="hidden" name="id" value={id} />
          <label className="block"><span className="label">Start from a file (PDF or Word)</span><input type="file" name="file" accept=".pdf,.docx,.txt,.md" required className="input py-1.5" /></label>
        </ActionForm>
        {others.length > 0 && (
          <ActionForm action={copyCv} submitLabel="Copy" icon="Copy" buttonClass="btn">
            <input type="hidden" name="id" value={id} />
            <label className="block"><span className="label">Or copy the base CV of another search</span>
              <select name="from" className="input" defaultValue=""><option value="" disabled>Choose a search…</option>{others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
          </ActionForm>
        )}
      </div>

      {cv ? (
        <ActionForm action={saveCv} submitLabel="Save base CV" icon="Save" pendingText="Saving…">
          <input type="hidden" name="id" value={id} />
          <div className="grid gap-3 md:grid-cols-2">
            <label className="block md:col-span-2"><span className="label">Headline</span><input name="headline" defaultValue={cv.headline ?? ""} className="input" /></label>
            <label className="block md:col-span-2"><span className="label">Profile (2-3 sentences)</span><textarea name="summary" defaultValue={cv.summary ?? ""} className="input min-h-20" /></label>
            <label className="block"><span className="label">Clients (one per line)</span><textarea name="clients" defaultValue={(cv.clients ?? []).join("\n")} className="input min-h-32" /></label>
            <label className="block"><span className="label">Links on the CV (one per line)</span><textarea name="links" defaultValue={(cv.links ?? []).join("\n")} className="input min-h-32" placeholder="linkedin.com/in/…" /></label>
          </div>

          <h3 className="mt-5 mb-2 text-[13px] font-semibold">Experience</h3>
          <div className="space-y-3">
            {roles.map((e, i) => (
              <fieldset key={i} className="rounded-lg border border-line p-3">
                <legend className="px-1 text-xs text-muted">{e.title ? `${e.title} – ${e.company}` : "Add a role"}</legend>
                <div className="grid gap-2 sm:grid-cols-12">
                  <label className="block sm:col-span-4"><span className="label">Title</span><input name={`role.${i}.title`} defaultValue={e.title} className="input py-1.5" /></label>
                  <label className="block sm:col-span-3"><span className="label">Company</span><input name={`role.${i}.company`} defaultValue={e.company} className="input py-1.5" /></label>
                  <label className="block sm:col-span-2"><span className="label">Type · city</span><input name={`role.${i}.location`} defaultValue={e.location ?? ""} className="input py-1.5" /></label>
                  <label className="block sm:col-span-1"><span className="label">From</span><input name={`role.${i}.start`} defaultValue={e.start} className="input py-1.5" /></label>
                  <label className="block sm:col-span-2"><span className="label">To</span><input name={`role.${i}.end`} defaultValue={e.end} className="input py-1.5" /></label>
                  <label className="block sm:col-span-12"><span className="label">Bullets (one per line)</span><textarea name={`role.${i}.bullets`} defaultValue={e.bullets.join("\n")} className="input min-h-20 text-sm" /></label>
                  {e.title && <label className="flex items-center gap-1.5 text-xs text-muted sm:col-span-12"><input type="checkbox" name={`role.${i}.remove`} className="h-3.5 w-3.5" />Remove this role</label>}
                </div>
              </fieldset>
            ))}
          </div>

          <div className="mt-5 grid gap-3 md:grid-cols-2">
            <label className="block md:col-span-2"><span className="label">Skills (one group per line: Group: item, item)</span><textarea name="skills" defaultValue={cv.skills.map((g) => `${g.group}: ${g.items.join(", ")}`).join("\n")} className="input min-h-32 text-sm" /></label>
            <label className="block"><span className="label">Education (Qualification | School | Year)</span><textarea name="education" defaultValue={cv.education.map((x) => [x.qualification, x.institution, x.end].filter(Boolean).join(" | ")).join("\n")} className="input min-h-16 text-sm" /></label>
            <label className="block"><span className="label">Certifications (one per line)</span><textarea name="certifications" defaultValue={(cv.certifications ?? []).join("\n")} className="input min-h-16 text-sm" /></label>
          </div>
        </ActionForm>
      ) : <p className="text-sm text-faint">No base CV yet: upload one or copy another search&apos;s.</p>}
    </Card>
  );
}
