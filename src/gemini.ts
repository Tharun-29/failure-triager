import { withRetry, withTimeout, TimeoutError } from "./backoff.js";
import type { LlmClient, LlmClientOptions, LlmMessage } from "./claude.js";

/**
 * Gemini backend — a free-tier-friendly alternative to the Claude client.
 * Get a free key at https://aistudio.google.com/apikey (no billing required;
 * it is rate-limited). Talks to the REST API directly via fetch, so it adds no
 * SDK dependency and reuses the same timeout + backoff wrappers as the Claude
 * client. Rate-limit (429) responses are retried with backoff, which the free
 * tier hits easily.
 */

export const DEFAULT_GEMINI_MODEL =
  process.env.GEMINI_MODEL ?? "gemini-3.6-flash";

const API_BASE = "https://generativelanguage.googleapis.com/v1beta";

export class GeminiApiError extends Error {
  readonly status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "GeminiApiError";
    this.status = status;
  }
}

export function isRetryableGeminiError(error: unknown): boolean {
  if (error instanceof TimeoutError) return true;
  if (error instanceof GeminiApiError && error.status !== undefined) {
    return error.status === 408 || error.status === 429 || error.status >= 500;
  }
  if (
    error instanceof Error &&
    /fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND/i.test(error.message)
  ) {
    return true;
  }
  return false;
}

interface GeminiResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
    finishReason?: string;
  }>;
  promptFeedback?: { blockReason?: string };
}

export function createGeminiClient(options: LlmClientOptions = {}): LlmClient {
  const apiKey =
    options.apiKey ??
    process.env.GEMINI_API_KEY ??
    process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not set. Get a free key at https://aistudio.google.com/apikey and export it (never hard-code it).",
    );
  }

  const model = options.model ?? DEFAULT_GEMINI_MODEL;
  // Thinking tokens count toward this cap, so leave room beyond the JSON itself.
  const maxTokens = options.maxTokens ?? 8192;
  const timeoutMs = options.timeoutMs ?? 60_000;
  const maxRetries = options.maxRetries ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 500;

  return {
    async complete(system: string, messages: LlmMessage[]): Promise<string> {
      return withRetry(
        () =>
          withTimeout(timeoutMs, async (signal) => {
            const body = {
              systemInstruction: { parts: [{ text: system }] },
              contents: messages.map((m) => ({
                // Gemini uses "model", not "assistant", for its own turns.
                role: m.role === "assistant" ? "model" : "user",
                parts: [{ text: m.content }],
              })),
              generationConfig: {
                maxOutputTokens: maxTokens,
                responseMimeType: "application/json",
              },
            };

            const res = await fetch(
              `${API_BASE}/models/${encodeURIComponent(model)}:generateContent`,
              {
                method: "POST",
                headers: {
                  "content-type": "application/json",
                  // Key goes in a header, never the URL query string.
                  "x-goog-api-key": apiKey,
                },
                body: JSON.stringify(body),
                signal,
              },
            );

            if (!res.ok) {
              const detail = await res.text().catch(() => "");
              throw new GeminiApiError(
                `Gemini API ${res.status}: ${detail.slice(0, 500)}`,
                res.status,
              );
            }

            const data = (await res.json()) as GeminiResponse;
            const parts = data.candidates?.[0]?.content?.parts;
            const text = Array.isArray(parts)
              ? parts.map((p) => p.text ?? "").join("").trim()
              : "";
            if (!text) {
              const reason =
                data.candidates?.[0]?.finishReason ??
                data.promptFeedback?.blockReason;
              throw new GeminiApiError(
                `Gemini returned no text${reason ? ` (reason: ${reason})` : ""}.`,
              );
            }
            return text;
          }),
        {
          maxRetries,
          baseDelayMs,
          isRetryable: isRetryableGeminiError,
        },
      );
    },
  };
}
