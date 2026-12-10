# For AI agents

**Here to run someone's job search?** Read [`llms.txt`](llms.txt): install, onboarding and the routine, step by step.
Quick start: `npm install && npm run setup && npm start`, then `npm run seeker -- doctor` and `npm run seeker -- brief`.

**Here to change the code?**
- `src/db/schema.ts`: tables. After a change: `npm run db:generate` (writes a migration in `drizzle/`, applied on the next `npm start`).
- `src/lib/services/*`: the logic. `registry.ts` is every action the CLI exposes (`npm run seeker -- actions`), with its guardrails.
- `src/lib/sources/*`: where jobs come from (`boards.ts` free company boards, `feed.ts` the paid Feed, `catalogue.ts` storage).
- `src/lib/apply/*`: the app's own form filler (autopilot only). `src/app/*`: the dashboard. `scripts/*`: setup, start, stop, the CLI, the worker.
- Before shipping: `npm run typecheck && npm run lint && npm run build`.
- Local only: no login, the dashboard binds to 127.0.0.1 and `src/proxy.ts` refuses other hosts. Keep it that way.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
