/**
 * One headless Chromium per process (worker / server), reused across PDF renders and form fills.
 * Each use gets its own isolated context (no shared cookies between applications or users).
 */
import type { Browser, BrowserContext } from "playwright";

const g = globalThis as unknown as { __osBrowser?: Promise<Browser> };

export async function browser() {
  if (!g.__osBrowser) {
    g.__osBrowser = import("playwright").then(({ chromium }) => chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] }));
    g.__osBrowser.then((b) => b.on("disconnected", () => { g.__osBrowser = undefined; })).catch(() => { g.__osBrowser = undefined; });
  }
  return g.__osBrowser;
}

export async function withContext<T>(fn: (ctx: BrowserContext) => Promise<T>, opts: { locale?: string } = {}) {
  const b = await browser();
  const ctx = await b.newContext({
    locale: opts.locale ?? "en-US", timezoneId: Intl.DateTimeFormat().resolvedOptions().timeZone, viewport: { width: 1280, height: 900 },
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36",
  });
  try { return await fn(ctx); } finally { await ctx.close().catch(() => {}); }
}

/** HTML → A4 PDF. */
export async function htmlToPdf(html: string) {
  return withContext(async (ctx) => {
    const page = await ctx.newPage();
    await page.setContent(html, { waitUntil: "load" });
    return Buffer.from(await page.pdf({ format: "A4", printBackground: true, margin: { top: "14mm", bottom: "14mm", left: "15mm", right: "15mm" } }));
  });
}
