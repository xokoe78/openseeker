"use client";
import { useActionState, useState } from "react";
import { Icon } from "@/components/ui";
import { finish, type OnboardState } from "./actions";

type Init = { firstName: string; lastName: string; email: string; phone: string; city: string; postcode: string; country: string; linkedinUrl: string; rightToWork: string; noticePeriod: string; salaryExpectation: string; dailyCap: number | null };

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="block"><span className="label">{label}</span>{children}{hint && <span className="mt-1 block text-xs text-faint">{hint}</span>}</label>;
}
function Section({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-surface p-5">
      <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-accent-soft text-xs text-accent">{n}</span>{title}</h2>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </section>
  );
}

export function OnboardingForm({ countries, initial }: { countries: [string, string][]; initial: Init }) {
  const [state, run, pending] = useActionState<OnboardState, FormData>(finish, null);
  const [home, setHome] = useState(initial.country || "US");
  return (
    <form action={run} className="mt-6 space-y-5">
      <Section n={1} title="You (used on every application)">
        <Field label="First name"><input name="firstName" required defaultValue={initial.firstName} className="input" autoComplete="given-name" /></Field>
        <Field label="Last name"><input name="lastName" defaultValue={initial.lastName} className="input" autoComplete="family-name" /></Field>
        <Field label="Email you apply with"><input name="email" type="email" required defaultValue={initial.email} className="input" autoComplete="email" /></Field>
        <Field label="Phone"><input name="phone" type="tel" defaultValue={initial.phone} className="input" autoComplete="tel" /></Field>
        <Field label="Country you live in">
          <select name="country" value={home} onChange={(e) => setHome(e.target.value)} className="input">{countries.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select>
        </Field>
        <Field label="City"><input name="city" defaultValue={initial.city} className="input" autoComplete="address-level2" /></Field>
        <Field label="Postcode / ZIP" hint="Only used to work out commute times."><input name="postcode" defaultValue={initial.postcode} className="input" autoComplete="postal-code" /></Field>
        <Field label="LinkedIn profile URL"><input name="linkedinUrl" type="url" defaultValue={initial.linkedinUrl} className="input" placeholder="https://www.linkedin.com/in/…" /></Field>
      </Section>

      <Section n={2} title="Your CV">
        <div className="sm:col-span-2">
          <Field label="Upload your CV (PDF, Word or text)" hint="It becomes your base CV. Each application gets a version reordered for the job, using only what's in it: nothing is ever invented.">
            <input name="cv" type="file" accept=".pdf,.docx,.txt,.md,application/pdf" className="input" />
          </Field>
        </div>
      </Section>

      <Section n={3} title="What you're looking for">
        <div className="sm:col-span-2">
          <Field label="Job titles (one per line)" hint="A job matches when its title contains all the words of one line, e.g. “data analyst” matches “Senior Data Analyst”.">
            <textarea name="titles" required rows={4} className="input" placeholder={"data analyst\nbi analyst\nanalytics engineer"} />
          </Field>
        </div>
        <Field label="Leave out titles with (one per line)"><textarea name="excludeTitles" rows={3} className="input" defaultValue={"intern\ngraduate\napprentice"} /></Field>
        <Field label="The job must mention one of (optional)" hint="Skills or tools, e.g. Python, SQL."><textarea name="mustMention" rows={3} className="input" /></Field>
        <fieldset className="sm:col-span-2"><legend className="label">Where</legend>
          <div className="flex flex-wrap gap-4 text-sm">
            {[["remote", "Remote", true], ["hybrid", "Hybrid", true], ["on_site", "On-site", false]].map(([v, l, on]) => (
              <label key={v as string} className="flex items-center gap-1.5"><input type="checkbox" name={`wp_${v}`} defaultChecked={on as boolean} className="h-4 w-4" />{l}</label>
            ))}
          </div>
        </fieldset>
        <Field label="Jobs in">
          <select name="jobCountry" key={home} defaultValue={home} className="input">{countries.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select>
        </Field>
        <Field label="Longest commute, door to door (minutes)" hint="For hybrid and on-site jobs."><input name="maxCommuteMin" type="number" min={10} max={240} defaultValue={60} className="input" /></Field>
        <fieldset><legend className="label">Type</legend>
          <div className="flex gap-4 text-sm">
            <label className="flex items-center gap-1.5"><input type="checkbox" name="permanentOk" defaultChecked className="h-4 w-4" />Permanent</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" name="contractOk" className="h-4 w-4" />Contract</label>
          </div>
        </fieldset>
        <Field label="Lowest yearly salary (optional)" hint="Jobs that state a lower salary are skipped."><input name="minSalary" inputMode="numeric" className="input" placeholder="e.g. 60000" /></Field>
        <Field label="Your salary expectation (for forms)"><input name="salaryExpectation" defaultValue={initial.salaryExpectation} className="input" placeholder="e.g. 70,000, negotiable" /></Field>
        <Field label="Lowest day rate, contracts (optional)"><input name="minDayRate" inputMode="numeric" className="input" placeholder="e.g. 400" /></Field>
        <div className="sm:col-span-2">
          <Field label="Anything else the fit check should know (optional)"><textarea name="notes" rows={2} className="input" placeholder="e.g. Analyst work with stakeholders, not pure data engineering." /></Field>
        </div>
      </Section>

      <Section n={4} title="Questions every form asks">
        <Field label="Right to work" hint="Where you're applying."><input name="rightToWork" defaultValue={initial.rightToWork} className="input" placeholder="e.g. US citizen, UK settled status" /></Field>
        <Field label="Do you need visa sponsorship?">
          <select name="needsSponsorship" defaultValue="" className="input"><option value="">Not sure</option><option value="no">No</option><option value="yes">Yes</option></select>
        </Field>
        <Field label="Notice period / start date"><input name="noticePeriod" defaultValue={initial.noticePeriod} className="input" placeholder="e.g. 1 month, or immediately" /></Field>
      </Section>

      <Section n={5} title="Your rules">
        <Field label="Never apply to (one per line)" hint="e.g. your current employer."><textarea name="blocklist" rows={3} className="input" /></Field>
        <Field label="Always ask me before applying to (one per line)" hint="Dream companies: you check those yourself."><textarea name="reviewCompanies" rows={3} className="input" /></Field>
        <Field label="Applications per day (empty = no limit)"><input name="dailyCap" type="number" min={1} max={200} defaultValue={initial.dailyCap ?? ""} className="input" /></Field>
        <label className="flex items-start gap-2 self-end text-sm"><input type="checkbox" name="autoApply" className="mt-0.5 h-4 w-4" />
          <span>Send good fits without asking me<span className="block text-xs text-muted">Off (recommended to start): you review each application and press Send.</span></span></label>
      </Section>

      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" disabled={pending} aria-busy={pending}>
          <Icon name={pending ? "LoaderCircle" : "Rocket"} size={15} className={pending ? "animate-spin" : undefined} />{pending ? "Setting up…" : "Finish setup"}
        </button>
        {state?.error && <span role="alert" className="text-sm font-medium text-red-600">{state.error}</span>}
      </div>
    </form>
  );
}
