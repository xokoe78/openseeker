/**
 * AI mapping: which answer goes in which form field. The candidate's facts (profile, resume, saved answers) are the
 * only source; anything required that they don't settle comes back in `unknown`, becomes a question for the user
 * (Profile → Answers), and the form is not sent until it is answered.
 */
import { z } from "zod";
import { MODEL, structured } from "@/lib/ai";
import type { Field } from "./form";

export const Mapping = z.object({
  fields: z.array(z.object({
    id: z.string().describe("The field id (f12…) exactly as given"),
    question: z.string().describe("The question in a few words, for the record"),
    action: z.enum(["fill", "select", "check", "upload_resume", "upload_cover_letter", "skip"]),
    value: z.string().nullable().describe("Text to type, or the option to pick (copy the option text) for select/radio/buttons/combobox"),
    values: z.array(z.string()).nullable().describe("For multi-choice checkboxes: the option texts to tick"),
  })),
  unknown: z.array(z.string()).describe("REQUIRED questions you cannot answer truthfully from the candidate's facts. Phrase each as a reusable question, e.g. 'Do you hold active SC security clearance?'. Empty if none."),
});
export type MappingResult = z.infer<typeof Mapping>;

export const FORM_RULES = `You fill in job application forms for one candidate, truthfully, using ONLY their facts, resume and saved answers given below.

Rules:
- Name, email, phone, location, LinkedIn/GitHub/portfolio URLs: from candidate_facts. Full-name fields get first + last name. Phone: as given.
- Resume / CV file inputs → action "upload_resume". Cover letter file inputs → "upload_cover_letter" when a cover letter is provided, else "skip" unless required. A cover-letter TEXT box → fill with the provided cover letter text.
- Right to work, visa sponsorship, notice period, availability, salary expectations, day rate, permanent/contract: from candidate_facts or saved_answers. Salary fields: use the stated expectation (numbers only if the field looks numeric).
- Diversity / equal-opportunities questions (gender, ethnicity, disability, sexual orientation, religion, age, veteran, pronouns): pick the "Prefer not to say" / "Decline to self-identify" / "I don't wish to answer" style option, unless candidate_facts or saved answers give a value. Never guess these.
- "How did you hear about us?" → a job-board style option ("Job board", "LinkedIn", "Indeed", "Other"; free text: "Job board").
- Consent / privacy / data-processing / "I confirm the information is accurate" checkboxes: tick them. Marketing / newsletter / "keep me informed of future roles" opt-ins: skip.
- Questions about experience with a tool or years of experience: answer from the resume only. If the resume clearly shows it, answer (for years, count from the dated roles conservatively). If it clearly doesn't, answer honestly ("No" / "0" / the lowest option) rather than claiming it. If it's genuinely unclear and the field is required, put it in unknown.
- Required open questions ("Why do you want to work here?", "Tell us about a project…"): write 2-5 honest sentences from the resume and the job, in the first person, in the candidate's English (British or American, from their country), no clichés, no invented facts.
- Optional open questions that need facts you don't have: skip. Optional fields already filled correctly: skip.
- Yes/No eligibility questions (security clearance, driving licence, willing to relocate, criminal record, specific certification, specific degree) not covered by the facts and required → unknown. Never assume yes.
- For select / radio / buttons / combobox, "value" must be (close to) one of the listed options. For searchable comboboxes (no options listed) give the text to type (e.g. "London").
- Give one entry per field id you were given (use "skip" when nothing should be entered).`;

export async function mapFields(o: { context: string; job: { title: string; company: string }; fields: Field[]; coverLetter?: string | null; hasCoverLetterFile: boolean; errors?: string[] }) {
  const list = o.fields.map((f) => {
    const opts = f.options?.length ? ` | options: ${f.options.map((x) => JSON.stringify(x)).join(", ")}` : f.searchable ? " | searchable (type to search)" : "";
    return `- ${f.id} [${f.kind}${f.inputType && f.kind === "text" ? `:${f.inputType}` : ""}${f.required ? ", required" : ""}] ${JSON.stringify(f.label.slice(0, 300))}${opts}${f.value ? ` | current: ${JSON.stringify(f.value.slice(0, 80))}` : ""}`;
  }).join("\n");
  const user = [
    `<job>${o.job.title} at ${o.job.company}</job>`,
    o.coverLetter ? `<cover_letter_text>\n${o.coverLetter}\n</cover_letter_text>` : "<cover_letter_text>(none)</cover_letter_text>",
    `Cover letter PDF available for upload: ${o.hasCoverLetterFile ? "yes" : "no"}. Tailored resume PDF available: yes.`,
    o.errors?.length ? `<validation_errors_from_last_attempt>\n${o.errors.join("\n")}\n</validation_errors_from_last_attempt>\nFix these: answer the fields they point at.` : "",
    `<form_fields>\n${list}\n</form_fields>`,
  ].filter(Boolean).join("\n\n");
  return structured({ schema: Mapping, system: FORM_RULES, user, cachedContext: o.context, model: MODEL(), effort: "low", maxTokens: 12000 });
}
