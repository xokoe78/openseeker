import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { COUNTRIES, WORKPLACES, countryCode } from "@/lib/constants";
import { getProfile } from "@/lib/services/profile";
import { currencyOf } from "@/lib/format";
import { Card, Icon, PageHeader } from "@/components/ui";
import { Submit } from "@/components/submit";
import { ActionButton } from "@/components/action-button";
import { preview, remove, runNow, save } from "../actions";
import { me } from "../../_lib";
import { BaseCv } from "./base-cv";

const EMPLOYMENT = [["full_time", "Full-time"], ["part_time", "Part-time"], ["contract", "Contract"], ["temporary", "Temporary"]];

export default async function SearchEdit({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { uid } = await me();
  const { id } = await params;
  const sp = await searchParams;
  const isNew = id === "new";
  if (!isNew && !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [s] = isNew ? [null] : await db.select().from(schema.searches).where(and(eq(schema.searches.id, id), eq(schema.searches.userId, uid)));
  if (!isNew && !s) notFound();
  const home = isNew ? countryCode((await getProfile(uid)).country) ?? "US" : "US";
  const others = isNew ? [] : (await db.select({ id: schema.searches.id, name: schema.searches.name, has: schema.searches.resume }).from(schema.searches).where(eq(schema.searches.userId, uid)).orderBy(schema.searches.priority)).filter((o) => o.id !== id && o.has).map(({ id, name }) => ({ id, name }));
  const v = s ?? { name: "", priority: 1, active: true, titles: [] as string[], excludeTitles: [] as string[], mustMention: [] as string[], excludeMentions: [] as string[], workplace: ["remote"], locations: [] as string[], country: home, maxCommuteMin: null, minSalary: null, minDayRate: null, minScore: null, employment: [] as string[], seniority: [] as string[], maxAgeDays: 30, perRun: 40, notes: "" };
  const lines = (a: string[]) => a.join("\n");

  return (
    <>
      <PageHeader icon="Search" title={isNew ? "New search" : v.name}>
        {!isNew && <a href="#cv" className="btn"><Icon name="FileUser" size={14} />Base CV</a>}
        {!isNew && s?.resume && <a href={`/api/searches/${id}/cv`} target="_blank" rel="noreferrer" className="btn"><Icon name="FileText" size={14} />Preview CV</a>}
        {!isNew && <ActionButton action={preview} fields={{ id }} label="Preview" icon="Eye" pendingText="Asking the job source…" hint="Counts matching jobs now and shows a sample. Free." />}
        {!isNew && <ActionButton action={runNow} fields={{ id }} label="Run now" icon="Play" className="btn-primary" pendingText="Searching…" hint="Fetches new jobs now (each new job costs 1 credit)" />}
      </PageHeader>
      {sp.saved && <p role="status" className="mb-4 text-sm text-green-700 dark:text-green-400"><Icon name="CircleCheck" size={14} className="mr-1 inline" />Saved.</p>}
      <form action={save} className="space-y-5">
        {!isNew && <input type="hidden" name="id" value={id} />}
        <Card title="Search" icon="Settings2">
          <div className="grid gap-3 sm:grid-cols-6">
            <label className="block sm:col-span-4"><span className="label">Name</span><input name="name" defaultValue={v.name} required className="input" /></label>
            <label className="block"><span className="label">Priority</span><input name="priority" type="number" min={1} defaultValue={v.priority} className="input" /></label>
            <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" name="active" defaultChecked={v.active} className="h-4 w-4 accent-[var(--accent)]" />Active</label>
            <label className="block sm:col-span-6"><span className="label">What you want (guides the AI fit check)</span><textarea name="notes" defaultValue={v.notes ?? ""} className="input min-h-16" /></label>
          </div>
        </Card>
        <Card title="Titles and keywords" icon="Tags">
          <p className="mb-3 text-xs text-muted">One per line (or comma separated). A title matches when it contains all the words of one line.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className="label">Job titles</span><textarea name="titles" defaultValue={lines(v.titles)} className="input min-h-40" /></label>
            <label className="block"><span className="label">Exclude titles with</span><textarea name="excludeTitles" defaultValue={lines(v.excludeTitles)} className="input min-h-40" /></label>
            <label className="block"><span className="label">Description must mention one of</span><textarea name="mustMention" defaultValue={lines(v.mustMention)} className="input" placeholder="e.g. Python" /></label>
            <label className="block"><span className="label">Skip if the description mentions</span><textarea name="excludeMentions" defaultValue={lines(v.excludeMentions)} className="input" placeholder="e.g. security clearance" /></label>
          </div>
        </Card>
        <Card title="Where and how" icon="MapPin">
          <div className="grid gap-3 sm:grid-cols-4">
            <fieldset className="sm:col-span-2"><legend className="label">Workplace</legend>
              <div className="flex flex-wrap gap-3 text-sm">{WORKPLACES.map((w) => <label key={w.value} className="flex items-center gap-1.5"><input type="checkbox" name="workplace" value={w.value} defaultChecked={v.workplace.includes(w.value)} className="h-4 w-4" />{w.label}</label>)}</div>
            </fieldset>
            <fieldset className="sm:col-span-2"><legend className="label">Employment (none ticked = any)</legend>
              <div className="flex flex-wrap gap-3 text-sm">{EMPLOYMENT.map(([k, l]) => <label key={k} className="flex items-center gap-1.5"><input type="checkbox" name="employment" value={k} defaultChecked={v.employment.includes(k)} className="h-4 w-4" />{l}</label>)}</div>
            </fieldset>
            <label className="block sm:col-span-2"><span className="label">Locations for hybrid / on-site (one per line, e.g. Austin|Round Rock)</span><textarea name="locations" defaultValue={lines(v.locations)} className="input" /></label>
            <label className="block"><span className="label">Max commute (min)</span><input name="maxCommuteMin" type="number" min={0} defaultValue={v.maxCommuteMin ?? ""} className="input" placeholder="e.g. 60" /></label>
            <label className="block"><span className="label">Country</span><select name="country" defaultValue={v.country} className="input">{COUNTRIES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}{!COUNTRIES.some(([c]) => c === v.country) && <option value={v.country}>{v.country}</option>}</select></label>
            <label className="block"><span className="label">Min salary ({currencyOf(v.country)} a year)</span><input name="minSalary" inputMode="numeric" defaultValue={v.minSalary ?? ""} className="input" /></label>
            <label className="block"><span className="label">Min day rate ({currencyOf(v.country)})</span><input name="minDayRate" inputMode="numeric" defaultValue={v.minDayRate ?? ""} className="input" /></label>
            <label className="block"><span className="label">Min fit score (empty = Settings)</span><input name="minScore" type="number" min={0} max={100} defaultValue={v.minScore ?? ""} className="input" placeholder="e.g. 40" /></label>
            <label className="block"><span className="label">Seniority (optional)</span><input name="seniority" defaultValue={v.seniority.join(", ")} className="input" placeholder="mid_level, senior" /></label>
            <label className="block"><span className="label">Posted within (days, 0 = any)</span><input name="maxAgeDays" type="number" min={0} max={90} defaultValue={v.maxAgeDays} className="input" /></label>
            <label className="block"><span className="label">Feed jobs per run</span><input name="perRun" type="number" min={1} max={200} defaultValue={v.perRun} className="input" /></label>
          </div>
        </Card>
        <div className="flex gap-2">
          <Submit className="btn-primary" icon="Save">Save</Submit>
          {!isNew && <Submit className="btn-ghost ml-auto text-red-600" icon="Trash2" formAction={remove}>Delete search</Submit>}
        </div>
      </form>
      {!isNew && <div id="cv" className="mt-6"><BaseCv id={id} cv={s?.resume ?? null} others={others} /></div>}
    </>
  );
}
