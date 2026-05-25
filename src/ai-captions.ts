import type { NormalizedEvent } from './types.js';

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_MODEL = 'google/gemini-2.0-flash-lite-001';
const DEFAULT_DELAY_MS = 2000;
const MAX_RETRIES = 5;

/** Wait before the next API call. */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Get the delay between AI caption requests. */
export function captionDelayMs(): number {
  const raw =
    process.env.OPENROUTER_DELAY_MS ?? process.env.GEMINI_DELAY_MS;
  const parsed = raw ? Number.parseInt(raw, 10) : DEFAULT_DELAY_MS;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_DELAY_MS;
}

/** Get the OpenRouter API key from the environment. */
export function openRouterApiKey(): string | undefined {
  return (
    process.env.OPENROUTER_API_KEY?.trim() || process.env.API_KEY?.trim()
  );
}

/** Get the model name to use for AI captions. */
export function openRouterModel(): string {
  const raw =
    process.env.OPENROUTER_MODEL?.trim() ||
    process.env.GEMINI_MODEL?.trim() ||
    DEFAULT_MODEL;
  return raw.includes('/') ? raw : `google/${raw}`;
}

/** Check whether the API error means the quota is used up. */
function isQuotaExhausted(message: string): boolean {
  return /limit:\s*0|insufficient credits|exceeded.*quota/i.test(message);
}

/** Decide whether AI caption generation should stop completely. */
export function shouldStopAiCaptions(message: string): boolean {
  return (
    isQuotaExhausted(message) || /not a valid model|invalid model/i.test(message)
  );
}

/** Work out how long to wait before retrying. */
function retryDelayMs(message: string): number {
  const match = message.match(/retry in (\d+(?:\.\d+)?)s/i);
  if (match) {
    return Math.ceil(Number(match[1]) * 1000) + 500;
  }
  return captionDelayMs();
}

/** Pull the scoreline out of a goal comment. */
function scorelineFromComment(comment: string): string | null {
  const match = comment.match(/Goal!\s+[^(]*?(\d+),\s+[^(]*?(\d+)/i);
  if (!match) return null;
  return `${match[1]}-${match[2]}`;
}

/** Build the prompt sent to the caption model. */
function buildPrompt(event: NormalizedEvent): string {
  const score = scorelineFromComment(event.comment);
  const facts = [
    `Event: ${event.type}`,
    event.minute !== null ? `Minute: ${event.minute}'` : null,
    event.player ? `Player: ${event.player}` : null,
    event.team ? `Team: ${event.team}` : null,
    score ? `Score after event: ${score}` : null,
    event.comment ? `Feed comment: ${event.comment}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  return `Write one short match highlight caption (1-2 sentences) for a story slide.
Include the minute, player name, and scoreline when those facts are present.
Do not invent facts that are not listed below.

${facts}`;
}

/** Send one caption request to OpenRouter. */
async function callOpenRouter(prompt: string): Promise<string> {
  const apiKey = openRouterApiKey();
  if (!apiKey) {
    throw new Error('OPENROUTER_API_KEY (or API_KEY) is not set');
  }

  const response = await fetch(OPENROUTER_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: openRouterModel(),
      messages: [{ role: 'user', content: prompt }],
    }),
  });

  const body = (await response.json()) as {
    error?: { message?: string };
    choices?: Array<{ message?: { content?: string } }>;
  };

  if (!response.ok) {
    throw new Error(body.error?.message ?? `OpenRouter error (${response.status})`);
  }

  const text = body.choices?.[0]?.message?.content?.trim();
  if (!text) {
    throw new Error('OpenRouter returned an empty caption');
  }

  return text;
}

/** Generate one AI caption for a highlight. */
export async function generateAiCaption(event: NormalizedEvent): Promise<string> {
  const prompt = buildPrompt(event);

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      return await callOpenRouter(prompt);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      if (isQuotaExhausted(message)) {
        throw error;
      }

      const isRateLimit = /429|rate.?limit/i.test(message);
      if (isRateLimit && attempt < MAX_RETRIES) {
        const waitMs = retryDelayMs(message);
        console.log(
          `Rate limited, retrying in ${Math.round(waitMs / 1000)}s (${attempt + 1}/${MAX_RETRIES})...`,
        );
        await sleep(waitMs);
        continue;
      }

      throw error;
    }
  }

  throw new Error('OpenRouter request failed after retries');
}
