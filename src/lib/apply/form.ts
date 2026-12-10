/**
 * Application forms in the browser: find the fields (with their questions and options), fill them, find buttons.
 * Works on any ATS form (generic DOM reading), with care for the common widgets: react-select comboboxes
 * (Greenhouse job-boards, Ashby), Yes/No button pairs (Ashby), hidden file inputs behind "Attach" buttons.
 * Fields are tagged in the page with data-os="f<n>" so the AI's answers map back to exact elements.
 */
import type { Frame, Locator, Page } from "playwright";

export type Field = {
  id: string;
  kind: "text" | "textarea" | "select" | "radio" | "checkbox" | "checkboxes" | "file" | "combobox" | "buttons";
  label: string;
  inputType?: string;
  required: boolean;
  options?: string[];
  value?: string;
  /** Free-search combobox (location autocomplete…): options appear only after typing. */
  searchable?: boolean;
};

/** In-page extractor (runs in the browser; must be self-contained). */
const EXTRACT = `(() => {
  const out = [];
  let n = Number(document.body.dataset.osN || 0);
  const tag = (el) => { if (!el.dataset.os) el.dataset.os = 'f' + (n++); return el.dataset.os; };
  const clean = (s) => (s || '').replace(/SVGs not supported by this browser\\.?/g, ' ').replace(/\\s+/g, ' ').trim();
  // Rendered text (skips hidden helper text such as Lever's "No location found"); textContent for unrendered nodes
  const txt = (e) => (e ? (e.innerText ?? e.textContent ?? '') : '');
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
  const byIds = (ids) => clean((ids || '').split(/\\s+/).map((i) => txt(document.getElementById(i)) || '').join(' '));
  const ownText = (el) => clean(Array.from(el.childNodes).filter((c) => c.nodeType === 3).map((c) => txt(c)).join(' '));
  function questionText(el) {
    let a = el.parentElement;
    for (let depth = 0; a && depth < 6; depth++, a = a.parentElement) {
      const cands = a.querySelectorAll('label, legend, [class*="label" i], [class*="question" i], [class*="title" i], h3, h4, p, span');
      let last = '';
      for (const c of cands) {
        if (c.contains(el) || el.contains(c)) continue;
        if (c.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING) continue; // must come before the field
        const t = clean(txt(c));
        if (t && t.length > 1 && t.length < 400 && !c.querySelector('input,select,textarea,button')) last = t; // keep the closest one
      }
      if (last) return last;
    }
    return '';
  }
  function labelOf(el) {
    if (el.getAttribute('aria-labelledby')) { const t = byIds(el.getAttribute('aria-labelledby')); if (t) return t; }
    if (el.id) { const l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]'); if (l && clean(txt(l))) return clean(txt(l)); }
    const wrap = el.closest('label'); if (wrap && clean(txt(wrap))) return clean(txt(wrap));
    if (el.getAttribute('aria-label')) return clean(el.getAttribute('aria-label'));
    const fs = el.closest('fieldset'); const lg = fs && fs.querySelector('legend'); if (lg && clean(txt(lg))) return clean(txt(lg));
    return questionText(el) || clean(el.getAttribute('placeholder')) || clean(el.getAttribute('name'));
  }
  const isReq = (el, label) => el.required || el.getAttribute('aria-required') === 'true' || /\\*\\s*$|\\(required\\)/i.test(label || '');
  const honeypot = (el) => /honeypot|bot[-_]?field|leave.*blank/i.test((el.name || '') + ' ' + (el.id || '') + ' ' + (el.className || ''));
  const optLabel = (el) => {
    if (el.id) { const l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]'); if (l) return clean(txt(l)); }
    const w = el.closest('label'); if (w) return clean(txt(w));
    if (el.getAttribute('aria-label')) return clean(el.getAttribute('aria-label'));
    const sib = el.nextElementSibling; if (sib) return clean(txt(sib));
    return clean(el.value);
  };
  // Yes/No button pairs (Ashby boolean questions)
  for (const c of document.querySelectorAll('div, fieldset')) {
    const btns = Array.from(c.querySelectorAll(':scope > button')).filter((b) => visible(b));
    if (btns.length < 2 || btns.length > 3) continue;
    const texts = btns.map((b) => clean(b.textContent));
    if (!texts.every((t) => /^(yes|no|not sure|maybe)$/i.test(t))) continue;
    if (c.dataset.os || c.closest('[data-os-yesno]')) continue;
    c.dataset.osYesno = '1';
    const gid = tag(c);
    btns.forEach((b, i) => { b.dataset.osOpt = gid + ':' + i; });
    const label = questionText(c) || labelOf(c);
    out.push({ id: gid, kind: 'buttons', label, required: /\\*/.test(label), options: texts, value: btns.filter((b) => b.getAttribute('aria-pressed') === 'true' || /selected|active/i.test(b.className)).map((b) => clean(b.textContent)).join('') });
  }
  const groups = new Map();
  for (const el of document.querySelectorAll('input, textarea, select')) {
    const type = (el.getAttribute('type') || el.tagName).toLowerCase();
    if (['hidden', 'submit', 'button', 'reset', 'image', 'search'].includes(type) || el.disabled || honeypot(el)) continue;
    if (el.closest('[data-os-yesno]')) continue; // the hidden input behind Yes/No buttons
    if (type === 'file') {
      // File inputs hide behind "Attach"/"Upload" buttons: use the question around it plus the input's name/id
      const own = labelOf(el);
      const q = questionText(el);
      const hint = clean([el.name, el.id, el.getAttribute('accept')].filter(Boolean).join(' '));
      const label = [q, /^(attach|upload|browse|choose file|select file)$/i.test(own) ? '' : own, hint ? '(' + hint + ')' : ''].filter(Boolean).join(' ');
      out.push({ id: tag(el), kind: 'file', label, required: isReq(el, q + ' ' + own), inputType: 'file' });
      continue;
    }
    const box01 = type === 'radio' || type === 'checkbox';
    if (!box01 && (el.getAttribute('aria-hidden') === 'true' || (getComputedStyle(el).opacity === '0' && el.tabIndex < 0))) continue; // react-select "required" shadows
    if (!visible(el) && !box01) continue;
    if (type === 'radio' || type === 'checkbox') {
      // Group by shared name, else by a container holding several boxes, else by the question above (Workable wraps each box alone)
      let box = el.closest('fieldset, [role="radiogroup"], [role="group"]');
      while (box && box.querySelectorAll('input[type="' + type + '"]').length < 2) box = box.parentElement && box.parentElement.closest('fieldset, [role="radiogroup"], [role="group"]');
      const shared = el.name && document.querySelectorAll('input[name="' + CSS.escape(el.name) + '"]').length > 1;
      const key = type + ':' + (shared ? 'n:' + el.name : box ? 'b:' + (box.id || tag(box)) : type === 'checkbox' ? 'q:' + (questionText(el) || tag(el)) : tag(el));
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(el);
      continue;
    }
    const role = el.getAttribute('role');
    if (role === 'combobox' || el.getAttribute('aria-autocomplete') === 'list') {
      const label = labelOf(el);
      out.push({ id: tag(el), kind: 'combobox', label, required: isReq(el, label) || /\\*/.test(label), value: clean(el.closest('[class*="control" i], [class*="container" i]')?.textContent || el.value) });
      continue;
    }
    const label = labelOf(el);
    if (el.tagName === 'SELECT') {
      const options = Array.from(el.options).map((o) => clean(o.textContent)).filter((t) => t && !/^(select|please select|choose|--)/i.test(t));
      out.push({ id: tag(el), kind: 'select', label, required: isReq(el, label), options, value: clean(el.selectedOptions[0]?.textContent) });
      continue;
    }
    out.push({ id: tag(el), kind: el.tagName === 'TEXTAREA' ? 'textarea' : 'text', inputType: type, label, required: isReq(el, label), value: el.value || '' });
  }
  for (const [key, els] of groups) {
    const vis = els.filter((e) => visible(e) || visible(e.closest('label') || e.parentElement || e));
    if (!vis.length) continue;
    const first = els[0];
    let box = first.closest('fieldset, [role="radiogroup"], [role="group"]');
    while (box && !els.every((e) => box.contains(e))) box = box.parentElement && box.parentElement.closest('fieldset, [role="radiogroup"], [role="group"]');
    let label = '';
    if (box) { const lg = box.querySelector('legend'); label = clean(lg ? lg.textContent : '') || (box.getAttribute('aria-labelledby') ? byIds(box.getAttribute('aria-labelledby')) : '') || clean(box.getAttribute('aria-label')); }
    if (!label) label = questionText(els.length > 1 ? (box || first.parentElement?.parentElement || first) : first) || '';
    const options = els.map((e) => { tag(e); return optLabel(e); });
    if (key.startsWith('checkbox') && els.length === 1) {
      const own = optLabel(first);
      out.push({ id: tag(first), kind: 'checkbox', label: label && label !== own ? label + ' — ' + own : own, required: isReq(first, own), options: [own] });
      continue;
    }
    const gid = (box && tag(box)) || tag(first) + 'g';
    els.forEach((e, i) => { e.dataset.osOpt = gid + ':' + i; });
    out.push({ id: gid, kind: key.startsWith('radio') ? 'radio' : 'checkboxes', label, required: els.some((e) => e.required) || /\\*/.test(label), options, value: els.filter((e) => e.checked).map(optLabel).join(', ') });
  }
  document.body.dataset.osN = String(n);
  return out;
})()`;

/** All fields in a frame. Comboboxes are opened briefly to read their options. */
export async function extractFields(frame: Frame): Promise<Field[]> {
  const fields = (await frame.evaluate(EXTRACT)) as Field[];
  for (const f of fields.filter((x) => x.kind === "combobox").slice(0, 25)) {
    try {
      const el = frame.locator(`[data-os="${f.id}"]`);
      await openCombo(frame, el);
      const opts = (await visibleOptions(frame)).map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean);
      await el.press("Escape").catch(() => {});
      if (!opts.length || /no options|type to search/i.test(opts.join(" "))) f.searchable = true;
      else f.options = opts.length > 40 ? [...opts.slice(0, 40), `…(${opts.length} options, type to search)`] : opts;
      if (opts.length > 40) f.searchable = true;
    } catch { f.searchable = true; }
  }
  return fields.filter((f) => f.label || f.kind === "file");
}

/** The frame holding the application form (some careers sites embed the ATS form in an iframe). */
export async function formFrame(page: Page): Promise<{ frame: Frame; count: number }> {
  let best = { frame: page.mainFrame(), count: -1 };
  for (const fr of page.frames()) {
    const count = await fr.evaluate(`document.querySelectorAll('input:not([type=hidden]), textarea, select').length`).catch(() => 0) as number;
    if (count > best.count) best = { frame: fr, count };
  }
  return best;
}

export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9£$%+ ]+/g, " ").replace(/\s+/g, " ").trim();

/** Best option for a wanted value: exact, then starts-with, then contains, then most shared words. */
export function bestOption(options: string[], want: string): number {
  const w = norm(want);
  if (!w) return -1;
  const o = options.map(norm);
  let i = o.findIndex((x) => x === w); if (i >= 0) return i;
  i = o.findIndex((x) => x.startsWith(w) || w.startsWith(x) && x.length > 1); if (i >= 0) return i;
  i = o.findIndex((x) => x.includes(w) || (w.includes(x) && x.length > 2)); if (i >= 0) return i;
  const ww = new Set(w.split(" "));
  let best = -1, score = 0;
  o.forEach((x, k) => { const s = x.split(" ").filter((t) => ww.has(t)).length / Math.max(1, x.split(" ").length); if (s > score) { score = s; best = k; } });
  return score >= 0.5 ? best : -1;
}

const loc = (frame: Frame, id: string) => frame.locator(`[data-os="${id}"]`).first();

async function clickOpt(frame: Frame, gid: string, idx: number) {
  const el = frame.locator(`[data-os-opt="${gid}:${idx}"]`).first();
  const tagName = await el.evaluate((e) => e.tagName).catch(() => "");
  if (tagName === "INPUT") {
    // Styled boxes (Workable, many React forms): the real input is hidden; click the visible wrapper the app listens to
    const hidden = await el.evaluate((e) => e.getAttribute("aria-hidden") === "true" || (e as HTMLElement).offsetWidth < 2 || getComputedStyle(e).opacity === "0").catch(() => false);
    if (hidden) {
      const wrap = el.locator('xpath=ancestor::*[@role="checkbox" or @role="radio" or self::label][1]');
      if (await wrap.count().catch(() => 0)) {
        await wrap.first().click({ timeout: 3000 });
        await frame.waitForTimeout(150);
        if (await el.isChecked().catch(() => true)) return;
      }
    }
    try { await el.check({ timeout: 3000 }); return; } catch {}
    try { await el.check({ force: true, timeout: 2000 }); return; } catch {}
    const id = await el.getAttribute("id");
    if (id) { await frame.locator(`label[for="${id}"]`).first().click({ timeout: 2000 }); return; }
    await el.evaluate((e) => (e as HTMLInputElement).click());
    return;
  }
  await el.click({ timeout: 3000 });
}

/** Fill one field. Returns what was entered (for the record), or throws with a short reason. */
export async function fillField(frame: Frame, f: Field, a: { action: string; value?: string | null; values?: string[] | null }, files: { resume?: string | null; coverLetter?: string | null }): Promise<string | null> {
  const el = loc(frame, f.id);
  switch (a.action) {
    case "skip": return null;
    case "upload_resume":
    case "upload_cover_letter": {
      const p = a.action === "upload_resume" ? files.resume : files.coverLetter;
      if (!p) throw new Error("no file to upload");
      await el.setInputFiles(p, { timeout: 8000 });
      await frame.waitForTimeout(600);
      return a.action === "upload_resume" ? "(resume uploaded)" : "(cover letter uploaded)";
    }
    case "fill": {
      const v = a.value ?? "";
      if (f.kind === "combobox") return fillCombobox(frame, el, v);
      if (f.kind === "select") return selectIn(el, f, v);
      if (f.kind === "checkbox") { if (/^(true|yes|1|checked|agree)/i.test(v)) await el.check({ force: true, timeout: 3000 }); return v; }
      if (f.inputType === "text" && /location|city|where/i.test(f.label) && v) {
        // Location inputs are often autocompletes without the combobox role (Lever, Google Places): type, then pick
        await el.fill("", { timeout: 5000 });
        await el.pressSequentially(v.slice(0, 40), { delay: 30, timeout: 8000 });
        await frame.waitForTimeout(1500);
        const opt = frame.locator('[role="option"]:visible, .pac-item:visible, [class*="suggestion" i] li:visible, .dropdown-results > *:visible').first();
        if (await opt.isVisible().catch(() => false)) { const t = (await opt.innerText().catch(() => v)).trim(); await opt.click({ timeout: 2000 }).catch(() => {}); return t || v; }
        return v;
      }
      await el.fill(v, { timeout: 5000 });
      return v;
    }
    case "select": {
      const v = a.value ?? a.values?.[0] ?? "";
      if (f.kind === "select") return selectIn(el, f, v);
      if (f.kind === "combobox") return fillCombobox(frame, el, v);
      if (f.kind === "radio" || f.kind === "buttons") {
        const i = bestOption(f.options ?? [], v);
        if (i < 0) throw new Error(`no option like "${v}"`);
        await clickOpt(frame, f.id, i);
        return f.options![i];
      }
      if (f.kind === "checkbox") { await el.check({ force: true, timeout: 3000 }); return f.options?.[0] ?? "checked"; }
      throw new Error(`can't select on a ${f.kind}`);
    }
    case "check": {
      const want = a.values?.length ? a.values : a.value ? [a.value] : [];
      if (f.kind === "checkbox") { await el.check({ force: true, timeout: 3000 }); return f.options?.[0] ?? "checked"; }
      const done: string[] = [];
      for (const v of want) {
        const i = bestOption(f.options ?? [], v);
        if (i >= 0) { await clickOpt(frame, f.id, i); done.push(f.options![i]); }
      }
      if (!done.length) throw new Error(`no option like "${want.join(", ")}"`);
      return done.join(", ");
    }
  }
  return null;
}

async function selectIn(el: Locator, f: Field, v: string) {
  const i = bestOption(f.options ?? [], v);
  if (i < 0) throw new Error(`no option like "${v}"`);
  await el.selectOption({ label: f.options![i] }, { timeout: 4000 }).catch(async () => {
    // option text had extra whitespace: match by index among real options
    const all = await el.locator("option").allInnerTexts();
    const k = all.findIndex((t) => norm(t) === norm(f.options![i]));
    await el.selectOption({ index: k }, { timeout: 4000 });
  });
  return f.options![i];
}

/** Open a combobox menu (react-select's input sits under an overlay: click can be intercepted, so focus + ArrowDown). */
async function openCombo(frame: Frame, el: Locator) {
  try { await el.click({ timeout: 2000 }); } catch { await el.focus().catch(() => {}); }
  await frame.waitForTimeout(250);
  if (!(await frame.locator('[role="option"]:visible').count().catch(() => 0))) { await el.press("ArrowDown").catch(() => {}); await frame.waitForTimeout(350); }
}

async function visibleOptions(frame: Frame) {
  return frame.locator('[role="option"]:visible').allInnerTexts().catch(() => [] as string[]);
}

async function fillCombobox(frame: Frame, el: Locator, v: string) {
  await openCombo(frame, el);
  // Fixed lists: pick straight from the open menu (typing can hide the right option)
  {
    const opts = frame.locator('[role="option"]:visible');
    const texts = (await opts.allInnerTexts().catch(() => [] as string[])).map((t) => t.replace(/s+/g, " ").trim());
    const i = texts.length && texts.length <= 40 ? bestOption(texts, v) : -1;
    if (i >= 0) { await opts.nth(i).click({ timeout: 3000 }); await frame.waitForTimeout(200); return texts[i]; }
  }
  await el.fill("", { timeout: 2000 }).catch(() => {});
  // type a short prefix: async lists (locations) search as you type
  const query = v.length > 30 ? v.slice(0, 30) : v;
  await el.pressSequentially(query, { delay: 25, timeout: 6000 });
  await frame.waitForTimeout(1200);
  const opts = frame.locator('[role="option"]:visible');
  const texts = (await opts.allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
  const i = bestOption(texts, v);
  if (i >= 0) { await opts.nth(i).click({ timeout: 3000 }); return texts[i]; }
  if (texts.length && !/no (options|results)/i.test(texts[0])) { await opts.first().click({ timeout: 3000 }); return texts[0]; }
  await el.press("Escape").catch(() => {});
  throw new Error(`no option like "${v}"`);
}

/** A visible button/link by text (first match in DOM order). */
export async function findButton(frame: Frame, re: RegExp): Promise<Locator | null> {
  const cands = frame.locator('button, a, input[type="submit"], input[type="button"], [role="button"]');
  const n = Math.min(await cands.count(), 300);
  for (let i = 0; i < n; i++) {
    const c = cands.nth(i);
    const t = ((await c.innerText().catch(() => "")) || (await c.getAttribute("value").catch(() => "")) || (await c.getAttribute("aria-label").catch(() => "")) || "").replace(/\s+/g, " ").trim();
    if (t && t.length < 60 && re.test(t) && (await c.isVisible().catch(() => false))) return c;
  }
  return null;
}

/** Visible validation messages after a submit attempt. */
export async function validationErrors(frame: Frame): Promise<string[]> {
  return (await frame.evaluate(`Array.from(document.querySelectorAll('[role="alert"], [aria-live="assertive"], .error, .error-message, [class*="error" i], [class*="invalid" i]'))
    .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && e.children.length < 6; })
    .map((e) => (e.textContent || '').replace(/\\s+/g, ' ').trim()).filter((t) => t && t.length < 200)`).catch(() => []) as string[])
    .filter((t, i, a) => a.indexOf(t) === i).slice(0, 15);
}

/** A CAPTCHA challenge on screen (not the invisible badge). */
export async function captchaVisible(page: Page): Promise<boolean> {
  for (const f of page.frames()) {
    const u = f.url();
    if (/recaptcha\/(api2|enterprise)\/bframe|hcaptcha\.com\/.*(challenge|hcaptcha\.html#frame=challenge)|challenges\.cloudflare\.com/.test(u)) {
      const el = await f.frameElement().catch(() => null);
      const box = el ? await el.boundingBox().catch(() => null) : null;
      if (box && box.width > 100 && box.height > 100) return true;
    }
  }
  return false;
}

/** Dismiss cookie banners (accept is the least invasive choice that makes the form usable). */
export async function acceptCookies(page: Page) {
  for (const fr of page.frames()) {
    const b = await findButton(fr, /^(accept( all)?( cookies)?|allow all( cookies)?|i agree|agree|got it|ok(ay)?|dismiss|accept and close|allow cookies)$/i).catch(() => null);
    if (b) { await b.click({ timeout: 2000 }).catch(() => {}); await page.waitForTimeout(300); return; }
  }
}
