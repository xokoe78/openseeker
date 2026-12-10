import { asc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { Card, Icon, PageHeader, cn } from "@/components/ui";
import { Submit } from "@/components/submit";
import { Text } from "@/components/fields";
import { getProfile } from "@/lib/services/profile";
import { answer, newAnswer, removeAnswer, saveDetails, saveEeo } from "./actions";
import { me } from "../_lib";

const PNTS = "Prefer not to say";
const EEO: [string, string, string[]][] = [
  ["gender", "Gender", [PNTS, "Male", "Female", "Non-binary", "Other"]],
  ["ethnicity", "Ethnicity", [PNTS, "Asian or Asian British", "Black, Black British, Caribbean or African", "Hispanic or Latino", "Mixed or multiple ethnic groups", "White", "Other ethnic group"]],
  ["disability", "Disability", [PNTS, "No", "Yes"]],
  ["veteran", "Veteran", [PNTS, "No", "Yes"]],
  ["sexualOrientation", "Sexual orientation", [PNTS, "Heterosexual / straight", "Gay or lesbian", "Bisexual", "Other"]],
  ["pronouns", "Pronouns", [PNTS, "He/him", "She/her", "They/them"]],
];

export default async function Profile({ searchParams }: { searchParams: Promise<{ saved?: string; welcome?: string }> }) {
  const { uid } = await me();
  const sp = await searchParams;
  const [p, answers] = await Promise.all([
    getProfile(uid),
    db.select().from(schema.answers).where(eq(schema.answers.userId, uid)).orderBy(sql`${schema.answers.answer} is not null`, asc(schema.answers.createdAt)),
  ]);
  const open = answers.filter((a) => a.answer == null).length;

  return (
    <>
      <PageHeader icon="UserRound" title="Profile" />
      {sp.welcome && <p className="mb-4 rounded-lg bg-accent-soft px-3 py-2 text-sm text-accent">Welcome. Check your details (every application uses them), then check the base CV of your search.</p>}
      {sp.saved && <p role="status" className="mb-4 text-sm text-green-700 dark:text-green-400"><Icon name="CircleCheck" size={14} className="mr-1 inline" />Saved.</p>}

      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Details used on applications" icon="IdCard" className="xl:col-span-2">
          <form action={saveDetails} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Text name="firstName" label="First name" value={p.firstName} />
            <Text name="lastName" label="Last name" value={p.lastName} />
            <Text name="email" label="Email for applications" type="email" value={p.email} />
            <Text name="phone" label="Phone" type="tel" value={p.phone} />
            <Text name="city" label="City" value={p.city} />
            <Text name="postcode" label="Postcode / ZIP (for commute times)" value={p.postcode} />
            <Text name="country" label="Country" value={p.country} placeholder="e.g. United States" />
            <Text name="headline" label="Headline" value={p.headline} placeholder="e.g. Data Analyst, SQL & Python" />
            <Text name="linkedinUrl" label="LinkedIn URL" type="url" value={p.linkedinUrl} />
            <Text name="githubUrl" label="GitHub URL" type="url" value={p.githubUrl} />
            <Text name="portfolioUrl" label="Portfolio" type="url" value={p.portfolioUrl} span="sm:col-span-2" />
            <Text name="rightToWork" label="Right to work (where you apply)" value={p.rightToWork} placeholder="e.g. US citizen, UK settled status" />
            <label className="block"><span className="label">Needs visa sponsorship</span>
              <select name="needsSponsorship" defaultValue={p.needsSponsorship == null ? "" : p.needsSponsorship ? "yes" : "no"} className="input"><option value="">—</option><option value="no">No</option><option value="yes">Yes</option></select></label>
            <Text name="noticePeriod" label="Notice period" value={p.noticePeriod} placeholder="e.g. 1 month" />
            <Text name="availableFrom" label="Available from" value={p.availableFrom} placeholder="e.g. immediately" />
            <Text name="salaryExpectation" label="Salary expectation" value={p.salaryExpectation} placeholder="e.g. 60,000" />
            <Text name="dayRate" label="Day rate (contracts)" value={p.dayRate} placeholder="e.g. 450 a day" />
            <fieldset className="sm:col-span-2"><legend className="label">Open to</legend>
              <div className="flex gap-4 text-sm">
                {([["permanentOk", "Permanent", p.permanentOk], ["contractOk", "Contract", p.contractOk], ["tempOk", "Temporary", p.tempOk]] as const).map(([n, l, v]) => (
                  <label key={n} className="flex items-center gap-1.5"><input type="checkbox" name={n} defaultChecked={v} className="h-4 w-4" />{l}</label>
                ))}
              </div>
            </fieldset>
            <label className="block sm:col-span-2 lg:col-span-4"><span className="label">Extra facts for the AI (true things not on your CV: achievements, tools, preferences)</span><textarea name="extraFacts" defaultValue={p.extraFacts ?? ""} className="input min-h-20" /></label>
            <div className="sm:col-span-2 lg:col-span-4"><Submit className="btn-primary" icon="Save">Save details</Submit></div>
          </form>
        </Card>

        <Card title={`Answers to form questions${open ? ` (${open} to answer)` : ""}`} icon="MessageSquareText">
          <div id="answers" className="space-y-3">
            <p className="text-xs text-muted">Questions met on application forms. Answer once: every future form reuses the answer.</p>
            {answers.map((a) => (
              <div key={a.id} className={cn("rounded-lg border p-2.5", a.answer == null ? "border-amber-300 bg-amber-50/60 dark:border-amber-500/30 dark:bg-amber-500/10" : "border-line")}>
                <div className="flex items-start gap-2 text-sm font-medium"><span className="flex-1">{a.question}</span>
                  <form action={removeAnswer}><input type="hidden" name="id" value={a.id} /><button className="btn btn-ghost btn-sm" aria-label="Delete question"><Icon name="Trash2" size={13} /></button></form>
                </div>
                <form action={answer} className="mt-1.5 flex gap-2">
                  <input type="hidden" name="id" value={a.id} />
                  <input name="answer" defaultValue={a.answer ?? ""} placeholder="Your answer" className="input py-1.5" aria-label={`Answer: ${a.question}`} />
                  <Submit className="btn-sm" icon="Check">Save</Submit>
                </form>
              </div>
            ))}
            <form action={newAnswer} className="grid gap-2 rounded-lg border border-dashed border-line p-2.5">
              <input name="question" placeholder="Add a question (e.g. Do you hold a driving licence?)" className="input py-1.5" aria-label="New question" />
              <div className="flex gap-2"><input name="answer" placeholder="Answer" className="input py-1.5" aria-label="New answer" /><Submit className="btn-sm" icon="Plus">Add</Submit></div>
            </form>
          </div>
        </Card>

        <Card title="Diversity questions" icon="Users">
          <form id="eeo" action={saveEeo} className="grid gap-3 sm:grid-cols-2">
            <p className="text-xs text-muted sm:col-span-2">Used only when a form asks. Default: prefer not to say.</p>
            {EEO.map(([k, l, opts]) => (
              <label key={k} className="block"><span className="label">{l}</span>
                <select name={k} defaultValue={p.eeo[k] ?? PNTS} className="input">{opts.map((o) => <option key={o}>{o}</option>)}</select></label>
            ))}
            <div className="sm:col-span-2"><Submit icon="Save">Save</Submit></div>
          </form>
        </Card>
      </div>
    </>
  );
}
