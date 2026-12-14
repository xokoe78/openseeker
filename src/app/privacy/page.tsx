import Link from "next/link";

export const metadata = { title: "Your data · OpenSeeker" };

// Plain words: what the app really does with the user's data.
export default function Privacy() {
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-6 text-sm leading-relaxed">
      <Link href="/" className="text-xs text-muted hover:text-accent">← Back</Link>
      <h1 className="text-lg font-semibold">Your data</h1>
      <p>OpenSeeker runs on your computer. Your profile, CVs, applications, emails and history live in a database inside the OpenSeeker folder (<code>data/db</code>). We never receive any of it.</p>
      <h2 className="font-semibold">What leaves your computer</h2>
      <ul className="list-disc space-y-1 pl-5">
        <li><b>Applications you send</b>: your details and CV go to the employer&apos;s own application form, as when you apply yourself.</li>
        <li><b>Your AI agent</b> (Claude Code, Codex…) reads what it needs to do the work, under that tool&apos;s own privacy terms. With autopilot (<code>ANTHROPIC_API_KEY</code>), the app sends job descriptions and your CV to Anthropic&apos;s API for fit checks, tailoring and forms.</li>
        <li><b>Job searches</b>: free company boards (Greenhouse, Lever, Ashby, Workable, SmartRecruiters) are read publicly. With the OpenSeeker Feed, your search filters (titles, country, keywords) are sent to openseeker.app with your key, never your CV or profile.</li>
        <li><b>Feed preview</b>: without a Feed key, the same filters are sent once a week per search, with no name or ID, to show how many jobs the Feed has for you. The answer is kept in memory for a day and the search isn&apos;t stored. Press “No thanks” on the Overview, or set <code>OPENSEEKER_NO_FEED_PREVIEW=1</code> in <code>.env</code>, to switch it off.</li>
        <li><b>Install count</b>: the first setup tells openseeker.app that one more install finished, with the OpenSeeker version, your system (Windows, macOS or Linux) and the link you came from. Nothing about you, and no ID. Set <code>OPENSEEKER_NO_COUNT=1</code> before setup to skip it.</li>
        <li><b>Commute checks</b>: your postcode or city and job locations are looked up on postcodes.io, OpenStreetMap and (UK) TfL.</li>
      </ul>
      <h2 className="font-semibold">Email</h2>
      <p>OpenSeeker has no access to your mailbox. If you allow it, your agent reads job-related emails with its own email tool and records them here. Nothing is ever sent from your inbox.</p>
      <h2 className="font-semibold">Deleting everything</h2>
      <p>Stop OpenSeeker and delete the <code>data</code> folder (or the whole OpenSeeker folder).</p>
    </main>
  );
}
