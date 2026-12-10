/**
 * One place for Claude calls. Structured outputs (zod) so callers get typed objects, never free text to parse.
 * Optional ("autopilot"): only used when ANTHROPIC_API_KEY is set. Without it the user's agent does this thinking itself.
 * Models are env-configurable (AI_MODEL, AI_MODEL_FAST). Cost: the fit check runs on every matched job, tailoring and
 * forms only on jobs that are sent.
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";

let client: Anthropic | null = null;
export const aiEnabled = () => !!process.env.ANTHROPIC_API_KEY;

export const MODEL = () => process.env.AI_MODEL ?? "claude-opus-5-5";
/** For high-volume steps (fit check, email sorting). Same model unless AI_MODEL_FAST is set. */
export const MODEL_FAST = () => process.env.AI_MODEL_FAST ?? MODEL();

export async function structured<S extends z.ZodType>(o: {
  schema: S; system: string; user: string; model?: string; effort?: "low" | "medium" | "high"; maxTokens?: number;
  /** Stable text (profile, resume) placed first and cached across calls. */
  cachedContext?: string;
}): Promise<z.infer<S> | null> {
  if (!aiEnabled()) throw new Error("ANTHROPIC_API_KEY is not set");
  client ??= new Anthropic();
  const model = o.model ?? MODEL();
  const system: Anthropic.Beta.BetaTextBlockParam[] = [{ type: "text", text: o.system }];
  if (o.cachedContext) system.push({ type: "text", text: o.cachedContext, cache_control: { type: "ephemeral" } });
  const res = await client.beta.messages.parse({
    model,
    max_tokens: o.maxTokens ?? 16000,
    ...(/claude-(opus-5|sonnet-5-5|fable)/.test(model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    output_config: { effort: o.effort ?? "low", format: betaZodOutputFormat(o.schema) },
    system,
    messages: [{ role: "user", content: o.user }],
  });
  if (res.stop_reason === "refusal") return null;
  return (res.parsed_output ?? null) as z.infer<S> | null;
}
