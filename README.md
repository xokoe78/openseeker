# OpenSeeker

**Your AI agent applies to jobs for you. You show up to the interviews.**

OpenSeeker is a free, open-source job search that runs on your computer. Your AI agent (Claude Code, Codex, or any agent that can run programs and use a browser) uses it to:

- **find jobs** on hundreds of company job boards, every few hours;
- **check fit** against your CV and what you're looking for, and skip the rest;
- **tailor your CV** to each job, using only what's really in it;
- **fill the application forms** and send them, after you review them or on its own (your choice);
- **follow up**: read employer replies in your mailbox (if you allow it), update each application and prepare you for interviews.

Everything stays on your computer. Free forever, MIT licence: copy it, change it, share it.

## Set up in 5 minutes

Tell your agent:

> Set me up with OpenSeeker: read https://openseeker.app/llms.txt

Or do it yourself (needs [Node.js](https://nodejs.org) 20.9 or newer):

```bash
git clone https://github.com/xokoe78/openseeker && cd openseeker
npm install
npm run setup     # creates the database, installs a PDF browser, builds the dashboard
npm start         # leave it running
```

Then open **http://localhost:3210** and fill in the setup form (about 5 minutes). `npm run stop` stops it.

## How it works

| | |
|---|---|
| **Dashboard** | http://localhost:3210: jobs, applications, tasks, interviews, inbox, settings. Only reachable from this computer. |
| **Your agent** | Drives everything with `npm run seeker -- …` (see [`llms.txt`](llms.txt)). Each session it pulls new jobs, checks fit, tailors CVs, fills forms and reads replies. |
| **Database** | Built in (`data/db`), started by `npm start`. Nothing to install. |
| **Autopilot** (optional) | Put `ANTHROPIC_API_KEY` in `.env` and the app does it all by itself, around the clock, without an agent session. |

You stay in control: a blocklist the agent can't override, an optional daily limit only you can raise, "always ask me first" companies, and sending without review only when you switch it on.

## Where the jobs come from

- **Free:** public job boards of about 260 companies on Greenhouse, Lever, Ashby, Workable and SmartRecruiters. Add any company in Settings, and the list grows as you go.
- **OpenSeeker Feed (optional, paid):** every job from LinkedIn, Indeed, recruiters and company career sites, de-duplicated and refreshed every few hours. Millions of live jobs, ready to use. One payment, no subscription: $39 for 2,500 new jobs, $59 for 5,000 or $79 for 10,000, valid 12 months, at [openseeker.app/feed](https://openseeker.app/feed). Your key is emailed to you after payment: give it to your agent or paste it in Settings. The sidebar shows how many jobs are left, and several packs add up. Help: support@openseeker.app.

## Commands

```bash
npm run setup                 # first time (and after pulling updates)
npm start / npm run stop      # run / stop OpenSeeker
npm run seeker -- doctor      # what's installed and what's missing
npm run seeker -- brief       # what needs doing
npm run seeker -- actions     # everything the agent can do
```

## Your data

Your data lives in `data/db` on your computer. OpenSeeker only sends:
- your application to the employer's own form;
- what your agent reads to do its work;
- your search filters (never your CV) to the Feed, if you use it;
- without the Feed: the same filters, once a week per search and with no name or ID, to show you how many jobs the Feed has. Say no once and it stops, or set `OPENSEEKER_NO_FEED_PREVIEW=1` in `.env`;
- one anonymous "installed" message after the first setup: the version, your system (Windows, macOS or Linux) and the link you came from. Nothing about you. `OPENSEEKER_NO_COUNT=1 npm run setup` skips it.

Delete the `data` folder to erase everything. More detail: [Your data](src/app/privacy/page.tsx) (in the dashboard, under "Your data").

## Contributing

Issues and pull requests are welcome. See [`AGENTS.md`](AGENTS.md) for the code map. Before a pull request: `npm run typecheck && npm run lint && npm run build`.

MIT licence. See [LICENSE](LICENSE).
