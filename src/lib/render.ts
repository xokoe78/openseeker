/**
 * Print templates: resume and cover letter as clean, ATS-friendly HTML (single column, real text, no images).
 * Look: large name, teal headline, spaced teal section labels with a hairline, role + dates on one line, teal bullets,
 * two-column skills table. A CV is never more than 2 pages, whatever the role → resumePdf() shrinks, then trims.
 */
import type { ResumeData } from "@/db/schema";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { htmlToPdf } from "@/lib/browser";

/** Open Sans (OFL), embedded so the PDF looks the same on any server (the Linux image has no Open Sans). */
let fontFace: string | null = null;
function openSans() {
  if (fontFace == null) {
    try { fontFace = `@font-face { font-family: "Open Sans"; src: url(data:font/ttf;base64,${readFileSync(join(process.cwd(), "src/assets/fonts/OpenSans.ttf")).toString("base64")}) format("truetype"); font-weight: 300 800; }`; }
    catch { fontFace = ""; }
  }
  return fontFace;
}

export const MAX_RESUME_PAGES = 2;

const esc = (s: string | null | undefined) => (s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** Escaped text with **bold** spans (used sparingly in bullets for the key phrase). */
const rich = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
const plain = (s: string) => s.replace(/\*\*/g, "");

const ACCENT = "#127a6a";
const FONT = `"Open Sans", "Segoe UI", Carlito, "Liberation Sans", Arial, sans-serif`;

/** Density levels: 0 = the design as-is; higher = tighter type and spacing (used only to stay within 2 pages). */
const DENSITY = [
  { base: 10, lh: 1.42, name: 25, gap: 13, li: 2, role: 17 },
  { base: 9.6, lh: 1.36, name: 24, gap: 11, li: 1.5, role: 13 },
  { base: 9.2, lh: 1.32, name: 23, gap: 9, li: 1, role: 10 },
  { base: 8.8, lh: 1.28, name: 22, gap: 8, li: 0.5, role: 7 },
];

const css = (d: (typeof DENSITY)[number]) => `
  ${openSans()}
  @page { size: A4; margin: 15mm 17mm 14mm; }
  * { box-sizing: border-box; }
  body { font-family: ${FONT}; color: #2b2f36; font-size: ${d.base}pt; line-height: ${d.lh}; margin: 0; }
  h1 { font-size: ${d.name}pt; font-weight: 700; color: #22262d; margin: 0 0 3px; letter-spacing: -0.3px; line-height: 1.1; }
  .head { font-size: ${d.base + 2.6}pt; color: ${ACCENT}; margin-bottom: 5px; }
  .contact { font-size: ${d.base - 1}pt; color: #6b7280; }
  .contact span { white-space: nowrap; display: inline-block; }
  .contact a { color: inherit; text-decoration: none; }
  .contact span + span::before { content: "·"; margin: 0 9px; color: #9ca3af; }
  h2 { font-size: ${d.base - 1.2}pt; font-weight: 700; color: ${ACCENT}; text-transform: uppercase; letter-spacing: 3.2px;
       border-bottom: 1px solid #e5e7eb; padding-bottom: 5px; margin: ${d.gap + 4}px 0 ${d.gap - 2}px; }
  p { margin: 0; }
  .profile { font-size: ${d.base + 0.6}pt; font-weight: 600; color: #22262d; line-height: 1.45; }
  .role { margin-bottom: ${d.role}px; break-inside: avoid; }
  .rt { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; break-after: avoid; }
  .t, .rt .t { font-weight: 700; color: #22262d; font-size: ${d.base + 1.1}pt; }
  .dash { color: #9ca3af; margin: 0 7px; }
  .rs { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; font-size: ${d.base - 0.4}pt; color: #4b5563; margin: 0 0 ${Math.round(d.role / 2.5)}px; break-after: avoid; }
  .rs b { color: #22262d; font-weight: 700; font-size: ${d.base - 0.2}pt; }
  .d { color: #4b5563; white-space: nowrap; }
  ul { margin: 0; padding: 0 0 0 22px; list-style: none; }
  li { margin: ${d.li}px 0; position: relative; break-inside: avoid; }
  li::before { content: "•"; color: ${ACCENT}; position: absolute; left: -12px; font-weight: 700; }
  li b { color: #22262d; }
  .clients { font-size: ${d.base - 0.6}pt; color: #4b5563; }
  .clients b { color: #22262d; font-weight: 600; letter-spacing: 1.5px; text-transform: uppercase; font-size: ${d.base - 1.6}pt; margin-right: 8px; }
  table.kv { border-collapse: collapse; width: 100%; }
  table.kv td { vertical-align: top; padding: ${d.li + 1.5}px 0; }
  table.kv td:first-child { width: 21%; font-weight: 700; color: #22262d; padding-right: 10px; }
  table.kv tr { break-inside: avoid; }
  .it { white-space: nowrap; }
`;

const sep = (xs: (string | null | undefined)[]) => xs.filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join("");

export function resumeHtml(r: ResumeData, density = 0) {
  const d = DENSITY[Math.min(Math.max(density, 0), DENSITY.length - 1)];
  // Links stay clickable in the PDF; long ones get a short label so the contact line fits on one row.
  const links = (r.links ?? []).map((l) => {
    const href = /^https?:/.test(l) ? l : `https://${l}`;
    const text = l.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
    return `<span><a href="${esc(href)}">${esc(text)}</a></span>`;
  });
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(r.name)} CV</title><style>${css(d)}</style></head><body>
<h1>${esc(r.name)}</h1>${r.headline ? `<div class="head">${esc(r.headline)}</div>` : ""}
<div class="contact">${sep([r.location, r.email, r.phone])}${links.join("")}</div>
${r.summary ? `<h2>Profile</h2><p class="profile">${rich(r.summary)}</p>` : ""}
${r.clients?.length ? `<p class="clients" style="margin-top:7px"><b>Clients</b>${r.clients.map(esc).join(" · ")}</p>` : ""}
<h2>Experience</h2>${r.experience.map((e) => `<div class="role">
<div class="rs"><span><span class="t">${esc(e.title)}</span><span class="dash">–</span><b>${esc(e.company)}</b>${e.location ? ` &nbsp;·&nbsp; ${esc(e.location)}` : ""}</span><span class="d">${esc(e.start)} – ${esc(e.end)}</span></div>${e.bullets.length ? `<ul>${e.bullets.map((b) => `<li>${esc(plain(b))}</li>`).join("")}</ul>` : ""}</div>`).join("")}
${r.projects?.length ? `<h2>Projects</h2>${r.projects.map((p) => `<div class="role"><div class="rt"><span class="t">${esc(p.name)}</span></div><div class="rs">${esc(p.description)}</div>${p.bullets?.length ? `<ul>${p.bullets.map((b) => `<li>${esc(plain(b))}</li>`).join("")}</ul>` : ""}</div>`).join("")}` : ""}
${r.skills.length ? `<h2>Skills</h2><table class="kv">${r.skills.map((s) => `<tr><td>${esc(s.group)}</td><td>${s.items.map((x) => `<span class="it">${esc(x)}</span>`).join(" &nbsp;·&nbsp; ")}</td></tr>`).join("")}</table>` : ""}
${r.education.length || r.certifications?.length || r.languages?.length ? `<h2>Education${r.certifications?.length ? " &amp; Certifications" : ""}</h2><table class="kv">
${r.education.map((e) => `<tr><td>${esc([e.start, e.end].filter(Boolean).join(" – ") || "Degree")}</td><td>${esc([e.qualification, e.institution].filter(Boolean).join(", "))}${e.details ? ` (${esc(e.details)})` : ""}</td></tr>`).join("")}
${r.certifications?.length ? `<tr><td>Certified</td><td>${r.certifications.map(esc).join(" &nbsp;·&nbsp; ")}</td></tr>` : ""}
${r.languages?.length ? `<tr><td>Languages</td><td>${r.languages.map(esc).join(" &nbsp;·&nbsp; ")}</td></tr>` : ""}
</table>` : ""}
</body></html>`;
}

/** Pages in a PDF made by Chromium. */
export const pdfPages = (pdf: Buffer) => (pdf.toString("latin1").match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length;

/**
 * The CV as a PDF of at most 2 pages. First tighter type/spacing; if still too long, older roles keep fewer bullets
 * (the most recent roles are never cut; nothing is ever reworded here). Returns the PDF and what had to be done.
 */
export async function resumePdf(r: ResumeData): Promise<{ pdf: Buffer; pages: number; density: number; trimmed: number }> {
  let last: Buffer | null = null;
  for (let density = 0; density < DENSITY.length; density++) {
    last = await htmlToPdf(resumeHtml(r, density));
    if (pdfPages(last) <= MAX_RESUME_PAGES) return { pdf: last, pages: pdfPages(last), density, trimmed: 0 };
  }
  // Trim: roles after the 3rd lose bullets from the end, oldest first, down to 1 bullet each.
  const t: ResumeData = structuredClone(r);
  let trimmed = 0;
  for (let keep = 3; keep >= 1; keep--) {
    for (let i = t.experience.length - 1; i >= 3; i--) {
      const e = t.experience[i];
      if (e.bullets.length > keep) { trimmed += e.bullets.length - keep; e.bullets = e.bullets.slice(0, keep); }
      last = await htmlToPdf(resumeHtml(t, DENSITY.length - 1));
      if (pdfPages(last) <= MAX_RESUME_PAGES) return { pdf: last, pages: pdfPages(last), density: DENSITY.length - 1, trimmed };
    }
  }
  return { pdf: last!, pages: pdfPages(last!), density: DENSITY.length - 1, trimmed };
}

export function coverLetterHtml(o: { name: string; contact: string; company: string; title: string; body: string; date: string }) {
  const d = DENSITY[0];
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Cover letter</title><style>${css(d)} body{font-size:10.5pt;line-height:1.55} p{margin:0 0 11px}</style></head><body>
<h1>${esc(o.name)}</h1><div class="contact" style="margin-bottom:22px">${sep(o.contact.split(" · "))}</div>
<p style="color:#6b7280">${esc(o.date)}</p><p><b>Re: ${esc(o.title)}, ${esc(o.company)}</b></p>
${plain(o.body).split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("")}
</body></html>`;
}

/** UK mobile/landline in the usual written form: 07752458230 → +44 7752 458230 (anything else unchanged). */
export function formatPhone(p?: string | null) {
  if (!p) return p ?? undefined;
  const d = p.replace(/[^\d+]/g, "");
  const m = d.match(/^(?:\+44|0044|0)(\d{4})(\d{6})$/);
  return m ? `+44 ${m[1]} ${m[2]}` : p;
}
