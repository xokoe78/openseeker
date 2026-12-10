/**
 * The auto-apply engine: open the job's application form in a headless browser, fill it from the candidate's facts
 * (AI mapping), attach the tailored CV (and cover letter), and submit. Everything it does is written to
 * applications.applyLog; screenshots before/after submit are kept as proof (documents kind "screenshot").
 *
 * Outcomes: applied | manual (LinkedIn/Indeed/account sites/captcha: the user applies, materials ready) |
 * needs_info (a required question the profile doesn't answer: asked once in Profile → Answers) | failed | dry_run.
 * A dry run does everything except clicking Submit.
 *
 * Runs one browser context per application (no shared cookies). Captchas and account walls are handed back to the
 * user rather than worked around. Only used in autopilot (ANTHROPIC_API_KEY); in agent mode the agent fills forms.
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import type { BrowserContext, Frame, Page } from "playwright";
import { db, schema } from "@/db/client";
import { withContext } from "@/lib/browser";
import { detectPlatform, findCompanyPosting, isAutomatable } from "@/lib/sources/platform";
import { candidateContext, getSettings } from "@/lib/services/profile";
import { askQuestion, ensureTask, setStatus } from "@/lib/services/records";
import { ensureCoverLetter, prepareApplication } from "@/lib/services/tailor";
import { log } from "@/lib/services/log";
import { mapFields, type MappingResult } from "./answers";
import { acceptCookies, captchaVisible, extractFields, fillField, findButton, formFrame, validationErrors, type Field } from "./form";
import { ACCOUNT_SITES, formUrl } from "./platforms";

type Outcome = "applied" | "manual" | "needs_info" | "failed" | "dry_run";
export type ApplyResult = { outcome: Outcome; detail: string; screenshots: string[] };

const RUN_MS = 4 * 60_000;
const APPLY_BTN = /^(apply( now| online| here)?|apply for (this|the) (job|role|position)|i'?m interested|start (your )?application|easy apply)$/i;
const NEXT_BTN = /^(next( step)?|continue|save (and|&) continue|proceed|next page)$/i;
const SUBMIT_BTN = /^(submit( your| my)?( application)?|send( my)?( application)?|complete( my)? application|finish( application)?|apply( now)?|submit & apply)$/i;
const SUCCESS = /thank(s| you)( so much)? for (applying|your application|your interest in)|application (has been |was )?(submitted|received|sent|complete)|we('ve| have) received your application|successfully (applied|submitted)|you('ve| have) applied/i;

const MANUAL_REASON: Record<string, string> = {
  linkedin: "LinkedIn Easy Apply: apply yourself, your tailored CV is ready",
  indeed: "Indeed: apply yourself, your tailored CV is ready",
  reed: "Reed needs your Reed account: apply yourself, your tailored CV is ready",
  totaljobs: "Totaljobs needs your account: apply yourself, your tailored CV is ready",
  cvlibrary: "CV-Library needs your account: apply yourself, your tailored CV is ready",
  glassdoor: "Glassdoor: apply yourself, your tailored CV is ready",
  workday: "Workday needs an account on the company's site: apply yourself, your tailored CV is ready",
};

/** Where to apply: the company's own form when we can find it. */
export async function resolveApplyTarget(applicationId: string): Promise<{ url: string | null; platform: string | null; automatable: boolean }> {
  const [a] = await db.select().from(schema.applications).where(eq(schema.applications.id, applicationId));
  if (!a) throw new Error("Application not found");
  const [j] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, a.jobId));
  const url = j.applyUrl ?? j.url;
  const platform = detectPlatform(url) ?? j.platform;
  if (url && isAutomatable(platform)) return { url, platform, automatable: true };
  const [co] = j.companyId ? await db.select().from(schema.companies).where(eq(schema.companies.id, j.companyId)) : [];
  const found = await findCompanyPosting(j.companyName, co?.domain, j.title).catch(() => null);
  if (found) {
    await db.update(schema.jobs).set({ applyUrl: found.url, platform: found.platform }).where(eq(schema.jobs.id, j.id));
    return { url: found.url, platform: found.platform, automatable: true };
  }
  return { url, platform, automatable: false };
}

export async function applyToApplication(applicationId: string, opts: { dryRun?: boolean; actor?: string } = {}): Promise<ApplyResult> {
  const actor = opts.actor ?? "system";
  const [a] = await db.select().from(schema.applications).where(eq(schema.applications.id, applicationId));
  if (!a) throw new Error("Application not found");
  const [j] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, a.jobId));
  const userId = a.userId;
  const steps: { at: string; step: string; detail?: string }[] = [];
  const step = (s: string, d?: string) => { steps.push({ at: new Date().toISOString(), step: opts.dryRun ? `[dry run] ${s}` : s, ...(d ? { detail: d.slice(0, 600) } : {}) }); };
  const screenshots: string[] = [];
  const saveLog = () => db.update(schema.applications).set({ applyLog: [...(a.applyLog ?? []), ...steps].slice(-200) }).where(eq(schema.applications.id, a.id));
  const finish = async (outcome: Outcome, detail: string, extra: Partial<typeof schema.applications.$inferInsert> = {}): Promise<ApplyResult> => {
    step(`outcome: ${outcome}`, detail);
    await saveLog();
    if (!opts.dryRun) await setStatus(actor, userId, a.id, outcome, outcome === "applied" ? null : detail, extra);
    else await log(userId, actor, "application.dry_run", `Test fill (not sent): ${j.title} at ${j.companyName}: ${outcome}, ${detail}`, { entityType: "application", entityId: a.id, applicationId: a.id });
    return { outcome, detail, screenshots };
  };

  try {
    if (!opts.dryRun) await db.update(schema.applications).set({ attempts: a.attempts + 1, status: "applying", statusAt: new Date() }).where(eq(schema.applications.id, a.id));
    // 1. Materials
    let app = a;
    if (!app.resumeDocId) {
      step("preparing tailored CV");
      await prepareApplication(a.id);
      [app] = await db.select().from(schema.applications).where(eq(schema.applications.id, a.id));
    }
    // 2. Where
    const target = await resolveApplyTarget(a.id);
    step("target", `${target.platform ?? "?"} ${target.url ?? "(no url)"}`);
    if (!target.url || !target.automatable) {
      const reason = MANUAL_REASON[target.platform ?? ""] ?? (target.url ? `This site can't be filled automatically (${target.platform}): apply yourself, your tailored CV is ready` : "No application link: apply yourself");
      if (!opts.dryRun) await ensureTask(actor, userId, { kind: "apply_manually", title: `Apply yourself: ${j.title} at ${j.companyName}`, description: `${reason}.\nLink: ${target.url ?? j.url ?? "(none)"}\nYour tailored CV${app.coverLetterDocId ? " and cover letter are" : " is"} on the job's page in OpenSeeker.`, applicationId: a.id, priority: 2 });
      return await finish("manual", reason, { method: "manual" });
    }
    const context = await candidateContext(userId, app.searchId); // form answers match the CV that was sent (the search's base CV)
    const settings = await getSettings(userId);
    const tmp = await mkdtemp(path.join(tmpdir(), "openseeker-apply-"));
    try {
      const writeDoc = async (id: string | null) => {
        if (!id) return null;
        const [d] = await db.select({ filename: schema.documents.filename, data: schema.documents.data }).from(schema.documents).where(eq(schema.documents.id, id));
        if (!d) return null;
        const p = path.join(tmp, d.filename.replace(/[^\w.\-]+/g, "_"));
        await writeFile(p, d.data);
        return p;
      };
      const files = { resume: await writeDoc(app.resumeDocId), coverLetter: await writeDoc(app.coverLetterDocId) };
      return await withContext(async (ctx) => {
        const timer = setTimeout(() => { step("timed out"); ctx.close().catch(() => {}); }, RUN_MS);
        try {
          return await run(ctx, target.url!, target.platform);
        } finally { clearTimeout(timer); }
      });

      async function shot(page: Page, label: string) {
        try {
          const png = await page.screenshot({ fullPage: true, timeout: 15_000 });
          const [d] = await db.insert(schema.documents).values({ userId, applicationId: a.id, kind: "screenshot", filename: `${label}-${Date.now()}.png`, mimeType: "image/png", size: png.length, data: png }).returning({ id: schema.documents.id });
          screenshots.push(d.id);
        } catch (e) { step("screenshot failed", String((e as Error).message ?? e)); }
      }

      async function run(ctx: BrowserContext, startUrl: string, platform: string | null): Promise<ApplyResult> {
        let page = await ctx.newPage();
        const url = formUrl(startUrl, platform);
        await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
        await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
        step("opened", page.url());
        await acceptCookies(page);
        let { frame, count } = await formFrame(page);
        // No form yet: click "Apply" (may open a new tab or navigate)
        if (count < 3) {
          let btn = null;
          for (const fr of page.frames()) { btn = await findButton(fr, APPLY_BTN); if (btn) break; }
          if (btn) {
            step("clicking apply button");
            const [popup] = await Promise.all([ctx.waitForEvent("page", { timeout: 6000 }).catch(() => null), btn.click({ timeout: 5000 }).catch(() => {})]);
            if (popup) { page = popup; await page.waitForLoadState("domcontentloaded").catch(() => {}); }
            await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
            await acceptCookies(page);
            ({ frame, count } = await formFrame(page));
            step("after apply click", page.url());
          }
        }
        if (ACCOUNT_SITES.test(page.url())) return manual(page, `needs an account on ${new URL(page.url()).hostname}`);
        const pwd = await frame.locator('input[type="password"]:visible').count().catch(() => 0);
        if (pwd > 0 && count < 10) return manual(page, `needs an account on ${new URL(page.url()).hostname} (sign-in page)`);
        if (count < 2) { await shot(page, "no-form"); return finish("failed", `no application form found on ${page.url()}`); }

        const answered: { q: string; a: string }[] = [];
        let coverLetter = app.coverLetter;
        // 3. Fill (multi-step forms: up to 6 pages)
        for (let pageNo = 1; pageNo <= 6; pageNo++) {
          const fields = await extractFields(frame);
          step(`page ${pageNo}: ${fields.length} fields`, fields.map((f) => `${f.label.slice(0, 50)}${f.required ? "*" : ""}`).join(" | "));
          // No full cover letters: only a REQUIRED cover-letter/motivation field gets a short note.
          const wantsLetter = fields.some((f) => f.required && /cover[\s_-]*letter|motivation|why .*(interested|apply|role|join)/i.test(f.label));
          if (wantsLetter && !coverLetter && settings.coverLetter !== "never") {
            step("writing cover letter (the form asks for one)");
            coverLetter = await ensureCoverLetter(a.id);
            const [fresh] = await db.select({ id: schema.applications.coverLetterDocId }).from(schema.applications).where(eq(schema.applications.id, a.id));
            files.coverLetter = await writeDoc(fresh?.id ?? null);
          }
          const r = await fillPage(frame, fields, coverLetter, answered);
          if (r) return r;
          const submit = await findSubmit(frame);
          const next = submit ? null : await findButton(frame, NEXT_BTN);
          if (!next) break;
          step("next page");
          await next.click({ timeout: 5000 });
          await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
          await page.waitForTimeout(800);
          ({ frame } = await formFrame(page));
        }
        await settle(frame);
        await shot(page, "filled");
        if (opts.dryRun) return finish("dry_run", `form filled (${answered.length} answers), not submitted`, {});

        // 4. Submit (one retry on validation errors)
        for (let attempt = 1; attempt <= 2; attempt++) {
          const before = page.url();
          const submit = await findSubmit(frame);
          if (!submit) { await shot(page, "no-submit"); return finish("failed", "couldn't find the submit button"); }
          step(`submitting (attempt ${attempt})`);
          await submit.click({ timeout: 8000 });
          const res = await waitOutcome(page, before);
          if (res === "success") {
            await shot(page, "submitted");
            await log(userId, actor, "application.sent", `Applied: ${j.title} at ${j.companyName}`, { entityType: "application", entityId: a.id, applicationId: a.id });
            return finish("applied", "application submitted", { appliedAt: new Date(), method: "form", formAnswers: answered });
          }
          if (res === "captcha") return manual(page, "blocked by a captcha: apply yourself");
          const errors = await validationErrors(frame);
          step("not accepted", errors.join(" | ") || "no confirmation seen");
          if (attempt === 2 || !errors.length) { await shot(page, "not-sent"); return finish("failed", errors.length ? `the form refused it: ${errors.slice(0, 3).join("; ")}` : "no confirmation after submitting (check the job page)", { formAnswers: answered }); }
          ({ frame } = await formFrame(page));
          const fields = await extractFields(frame);
          const r = await fillPage(frame, fields, coverLetter, answered, errors);
          if (r) return r;
        }
        return finish("failed", "not submitted");

        async function fillPage(fr: Frame, fields: Field[], letter: string | null, record: { q: string; a: string }[], errors?: string[]): Promise<ApplyResult | null> {
          if (!fields.length) return null;
          const map: MappingResult | null = await mapFields({ context, job: { title: j.title, company: j.companyName }, fields, coverLetter: letter, hasCoverLetterFile: !!files.coverLetter, errors });
          if (!map) return finish("failed", "the AI could not read this form");
          const byId = new Map(fields.map((f) => [f.id, f]));
          const unknown = [...map.unknown];
          for (const f of fields) {
            const m = map.fields.find((x) => x.id === f.id);
            if (f.required && !f.value && (!m || m.action === "skip") && f.kind !== "file" && !unknown.some((u) => u.toLowerCase().includes(f.label.toLowerCase().slice(0, 30)))) unknown.push(f.label.replace(/\s*\*\s*$/, ""));
          }
          if (unknown.length) {
            if (!opts.dryRun) for (const q of unknown) await askQuestion(userId, q, a.id);
            await shot(page, "needs-info");
            return finish("needs_info", `the form asks things your profile doesn't say: ${unknown.slice(0, 4).join("; ")}`);
          }
          // Files first: some boards (Lever, Workable, Ashby) parse the CV and prefill fields, which must not overwrite our answers
          const ordered = [...map.fields].sort((x, y) => Number(!x.action.startsWith("upload")) - Number(!y.action.startsWith("upload")));
          let uploaded = false;
          for (const m of ordered) {
            if (uploaded && !m.action.startsWith("upload")) { await settle(fr); uploaded = false; }
            const f = byId.get(m.id);
            if (!f || m.action === "skip") continue;
            try {
              const v = await fillField(fr, f, m, files);
              if (m.action.startsWith("upload")) uploaded = true;
              if (v != null) record.push({ q: m.question || f.label, a: v.slice(0, 1000) });
            } catch (e) {
              step(`couldn't fill "${f.label.slice(0, 60)}"`, String((e as Error).message ?? e).split("\n")[0]);
            }
          }
          return null;
        }
      }

      /** Wait for CV parsing / uploads to finish ("Analyzing resume…", "Uploading…"), up to 15s. */
      async function settle(fr: Frame) {
        const end = Date.now() + 15_000;
        await fr.waitForTimeout(1500);
        while (Date.now() < end) {
          const busy = await fr.evaluate(`/analy[sz]ing|uploading|parsing|processing your (cv|resume)/i.test(document.body ? document.body.innerText : '')`).catch(() => false);
          if (!busy) return;
          await fr.waitForTimeout(1000);
        }
      }

      async function findSubmit(fr: Frame) {
        const b = (await findButton(fr, /^submit/i)) ?? (await findButton(fr, SUBMIT_BTN));
        if (b) return b;
        const t = fr.locator('button[type="submit"]:visible, input[type="submit"]:visible').first();
        return (await t.count().catch(() => 0)) ? t : null;
      }

      async function waitOutcome(page: Page, before: string): Promise<"success" | "captcha" | "unknown"> {
        const end = Date.now() + 25_000;
        while (Date.now() < end) {
          await page.waitForTimeout(1500);
          if (await captchaVisible(page)) return "captcha";
          const urlNow = page.url();
          if (urlNow !== before && /confirm|thank|success|submitted|complete/i.test(urlNow)) return "success";
          for (const fr of page.frames()) {
            const text = await fr.evaluate(`document.body ? document.body.innerText.slice(0, 20000) : ''`).catch(() => "") as string;
            if (SUCCESS.test(text)) return "success";
          }
        }
        return "unknown";
      }

      async function manual(page: Page, reason: string): Promise<ApplyResult> {
        await shot(page, "manual");
        if (!opts.dryRun) await ensureTask(actor, userId, { kind: "apply_manually", title: `Apply yourself: ${j.title} at ${j.companyName}`, description: `${reason}.\nLink: ${page.url()}\nYour tailored CV${app.coverLetterDocId ? " and cover letter are" : " is"} on the job's page in OpenSeeker.`, applicationId: a.id, priority: 2 });
        return finish("manual", reason, { method: "manual" });
      }
    } finally {
      await rm(tmp, { recursive: true, force: true }).catch(() => {});
    }
  } catch (e) {
    const msg = String((e as Error).message ?? e).split("\n")[0].slice(0, 300);
    step("error", msg);
    try { return await finish("failed", `error: ${msg}`); } catch { return { outcome: "failed", detail: msg, screenshots }; }
  }
}
