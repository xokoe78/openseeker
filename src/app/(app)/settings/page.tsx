import { sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { Badge, Card, Icon, PageHeader } from "@/components/ui";
import { Submit } from "@/components/submit";
import { Check } from "@/components/fields";
import { ActionForm } from "@/components/action-form";
import { getSettings } from "@/lib/services/profile";
import { feedKey, feedStatus } from "@/lib/sources/feed";
import { aiEnabled } from "@/lib/ai";
import { systemTz } from "@/lib/time";
import { day } from "@/lib/format";
import { addCompanyBoard, saveAutomation, saveEmail, saveFeedKey, saveName } from "./actions";
import { me } from "../_lib";

export default async function Settings({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const { u, uid } = await me();
  const sp = await searchParams;
  const [s, key, boards] = await Promise.all([
    getSettings(uid), feedKey(),
    db.select({ n: sql<number>`count(*)::int`, live: sql<number>`count(*) filter (where ${schema.boards.lastFetchedAt} is not null)::int` }).from(schema.boards),
  ]);
  const feed = key ? await feedStatus() : null;
  return (
    <>
      <PageHeader icon="Settings" title="Settings" />
      {sp.saved && <p role="status" className="mb-4 text-sm text-green-700 dark:text-green-400"><Icon name="CircleCheck" size={14} className="mr-1 inline" />Saved.</p>}
      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Applying" icon="Send" className="xl:row-span-2">
          <form action={saveAutomation} className="space-y-4">
            <Check name="autoApply" label="Send applications without asking me" on={s.autoApply}
              hint={`Off: everything is found, checked and prepared, and you press Send now on each one. ${aiEnabled() ? "On: the app sends them itself, within the limits below." : "On: your agent sends good fits in its sessions, within the limits below."}`} />
            <label className="block"><span className="label">Always ask me first for these companies (one per line)</span>
              <textarea name="reviewCompanies" defaultValue={s.reviewCompanies.join("\n")} rows={3} placeholder={"Dream companies, e.g.\nSpotify\nStripe"} className="input" /></label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block"><span className="label">Applications per day (optional)</span><input name="dailyCap" type="number" min={1} defaultValue={s.dailyCap ?? ""} placeholder="No limit" className="input" /></label>
              <label className="block"><span className="label">Minimum fit score (0-100)</span><input name="minScore" type="number" min={0} max={100} defaultValue={s.minScore} className="input" /></label>
              <label className="block"><span className="label">Same company again after (days)</span><input name="companyCooldownDays" type="number" min={0} max={365} defaultValue={s.companyCooldownDays} className="input" /></label>
              <label className="block"><span className="label">Look for new jobs every (hours)</span><input name="searchEveryHours" type="number" min={1} max={48} defaultValue={s.searchEveryHours} className="input" /></label>
              <label className="block"><span className="label">Send from (hour)</span><input name="applyFrom" type="number" min={0} max={23} defaultValue={s.applyFrom} className="input" /></label>
              <label className="block"><span className="label">Until (hour)</span><input name="applyTo" type="number" min={1} max={24} defaultValue={s.applyTo} className="input" /></label>
              <label className="block"><span className="label">Timezone</span><input name="timezone" defaultValue={s.timezone ?? ""} placeholder={`${systemTz()} (this computer)`} className="input" /></label>
              <label className="block"><span className="label">Cover letter</span>
                <select name="coverLetter" defaultValue={s.coverLetter} className="input"><option value="when_asked">Only when the form asks (a short note)</option><option value="never">Never</option></select></label>
            </div>
            <Check name="tailorResume" label="Tailor the CV to each job" on={s.tailorResume} hint="Reorders and rewords your real experience; never adds anything." />
            <Check name="agenciesOk" label="Apply to recruitment agencies" on={s.agenciesOk} />
            <Submit className="btn-primary" icon="Save">Save</Submit>
          </form>
        </Card>

        <Card title="Job sources" icon="Radar">
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">Free company boards</span><Badge tone="green" icon="CircleCheck">{boards[0].n} companies</Badge>
              <span className="text-xs text-muted">{boards[0].live} read so far</span>
            </div>
            <p className="text-xs text-muted">Companies that publish their jobs on Greenhouse, Lever, Ashby, Workable or SmartRecruiters. Free, no account. Grows on its own as new jobs come in.</p>
            <ActionForm action={addCompanyBoard} submitLabel="Add" icon="Plus" buttonClass="btn btn-sm">
              <div className="grid gap-2 sm:grid-cols-[1fr_12rem]">
                <input name="url" required placeholder="A company's job board link, e.g. https://jobs.lever.co/acme" className="input" aria-label="Board link" />
                <input name="companyName" placeholder="Company name (optional)" className="input" aria-label="Company name" />
              </div>
            </ActionForm>
            <div id="feed" className="border-t border-line pt-4">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="font-medium">OpenSeeker Feed</span>
                {feed?.ok ? <Badge tone="green" icon="CircleCheck">Connected{feed.usage?.plan ? `: ${feed.usage.plan}` : ""}</Badge> : key ? <Badge tone="red" icon="TriangleAlert">{feed?.error ?? "Not reachable"}</Badge> : <Badge tone="slate" icon="CircleDashed">Not connected</Badge>}
                {feed?.usage?.expiresAt && <span className="text-xs text-muted">until {day(feed.usage.expiresAt)}</span>}
                {feed?.usage?.used != null && <span className="text-xs text-muted">{feed.usage.used.toLocaleString("en-US")}{feed.usage.limit ? ` of ${feed.usage.limit.toLocaleString("en-US")}` : ""} jobs used</span>}
              </div>
              <p className="mb-2 text-xs text-muted">Every new job from LinkedIn, Indeed, recruiters and company sites, refreshed every few hours. One payment, no subscription. Several packs add up: <a className="underline" href="https://openseeker.app/feed" target="_blank" rel="noreferrer">openseeker.app/feed</a>.</p>
              <ActionForm action={saveFeedKey} submitLabel={key ? "Add key" : "Connect"} icon="KeyRound" buttonClass="btn btn-sm">
                <input name="key" type="password" autoComplete="off" placeholder={key ? "Bought another pack? Paste its key" : "Paste your Feed key (it was emailed to you)"} className="input" aria-label="Feed key" />
              </ActionForm>
              {key && <ActionForm action={saveFeedKey} submitLabel="Disconnect the Feed" icon="Unplug" buttonClass="btn btn-ghost btn-sm" className="mt-2"><input type="hidden" name="remove" value="1" /></ActionForm>}
            </div>
          </div>
        </Card>

        <Card title="Email" icon="Mail">
          <div id="email" className="space-y-3">
            <p className="text-xs text-muted">Your agent reads your job emails with its own email tool, only if you allowed it during setup. It updates your applications from replies and tidies your inbox as set here. OpenSeeker never sends email.</p>
            <form action={saveEmail} className="space-y-3">
              <label className="block"><span className="label">Label for job emails</span><input name="emailLabel" defaultValue={s.emailLabel} className="input" /></label>
              <Check name="emailArchive" label="Move job emails out of the inbox (labelled, archived)" on={s.emailArchive} />
              <Check name="keepImportantInInbox" label="Keep interview invites, offers and questions in the inbox" on={s.keepImportantInInbox} />
              <Submit icon="Save">Save</Submit>
            </form>
          </div>
        </Card>

        <Card title="You" icon="UserCog">
          <form action={saveName} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <label className="block"><span className="label">Name</span><input name="name" defaultValue={u.name} className="input" /></label>
            <label className="block"><span className="label">Email you apply with</span><input name="email" type="email" defaultValue={u.email} className="input" /></label>
            <Submit icon="Save">Save</Submit>
          </form>
          <p className="mt-3 text-xs text-muted">{aiEnabled() ? "Autopilot is on (ANTHROPIC_API_KEY in .env): the app checks fit, tailors CVs and fills forms by itself." : "Agent mode: your AI agent checks fit, tailors CVs and fills forms in its sessions. Add ANTHROPIC_API_KEY to .env for autopilot."}</p>
        </Card>
      </div>
    </>
  );
}
