import { claudeCodeModels } from "./claude-code";
import { instanceSecret } from "./vault";

/**
 * « Auto » Claude Code model: before each turn, GLM (the instance's Z.AI key) reads the message and
 * picks how strong a model it needs, run on the newest Haiku, Sonnet or Opus Claude Code offers. Never
 * Fable. GLM unreachable or unsure: Sonnet. A short follow-up keeps the model the conversation was on.
 */
export const AUTO_MODEL = "auto";

export const AUTO_MODEL_INFO = {
  id: AUTO_MODEL,
  reasoning: false,
  label: "Auto",
  description: "GLM picks Haiku, Sonnet or Opus for each message",
};

const TIERS = ["haiku", "sonnet", "opus"] as const;
export type Tier = (typeof TIERS)[number];

const GLM_URL = "https://api.z.ai/api/coding/paas/v4/chat/completions";
const GLM_MODEL = "glm-5.3";
const GLM_TIMEOUT_MS = 8_000;
/** What GLM reads: the end of the turn's text, where the message is (context comes first), not a whole pasted log. */
const MAX_PROMPT = 6_000;
const FALLBACK: Tier = "sonnet";

const SYSTEM = `You route a user's request to the Claude model that should handle it. Answer with exactly one word: haiku, sonnet, opus or same.
- haiku: greetings, small talk, quick facts, short rewrites or translations, simple questions with an obvious answer.
- sonnet: everyday work: writing, summaries, research with tools, ordinary code changes, multi-step tasks of moderate size.
- opus: hard reasoning, architecture or design decisions, tricky debugging, large or risky code changes, long autonomous tasks, anything where a mistake is costly.
- same: a short follow-up that only continues the previous request ("yes", "go ahead", "do it", "thanks", "and the other one?").
When unsure between two, pick the stronger one.`;

/** Tier each conversation's session last ran on, for « same ». Lost on restart: Sonnet then. */
const lastTier = new Map<string, Tier>();

/** GLM's one word read as a tier; « same » (or anything else) is null. */
export function readTier(answer: string): Tier | "same" | null {
  const word = answer.trim().toLowerCase().match(/[a-z]+/)?.[0];
  if (word === "same") return "same";
  return TIERS.find((t) => t === word) ?? null;
}

async function askGlm(text: string): Promise<string> {
  const key = await instanceSecret("GLM_API_KEY", "ZAI_API_KEY");
  if (!key) throw new Error("no GLM_API_KEY in the vault");
  const res = await fetch(GLM_URL, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      model: GLM_MODEL,
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: text.slice(-MAX_PROMPT) },
      ],
      max_tokens: 10,
      thinking: { type: "disabled" },
    }),
    signal: AbortSignal.timeout(GLM_TIMEOUT_MS),
  });
  // The status only: the body could echo the request.
  if (!res.ok) throw new Error(`GLM ${res.status}`);
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return data.choices?.[0]?.message?.content ?? "";
}

/** Newest model of a tier among the ones Claude Code offers (the plain one before its 1M variant); its alias otherwise. */
export function newestOf(models: { id: string }[], tier: Tier) {
  const family = models.filter((m) => m.id.startsWith(`claude-${tier}-`));
  return (family.find((m) => !m.id.endsWith("[1m]")) ?? family[0])?.id ?? tier;
}

/** The Claude Code model this turn of `sessionKey` runs on. */
export async function routeClaudeCodeModel(sessionKey: string, text: string) {
  const answer = await askGlm(text).then(readTier, (err) => {
    console.error("claude code auto: GLM", err instanceof Error ? err.message : err);
    return null;
  });
  const tier = answer === "same" ? (lastTier.get(sessionKey) ?? FALLBACK) : (answer ?? FALLBACK);
  lastTier.set(sessionKey, tier);
  const model = newestOf(await claudeCodeModels().catch(() => []), tier);
  console.log(`claude code auto: ${tier} → ${model}`);
  return model;
}
