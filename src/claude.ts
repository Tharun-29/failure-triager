import Anthropic from "@anthropic-ai/sdk";
import { withRetry, withTimeout, TimeoutError } from "./backoff.js";

export const DEFAULT_MODEL =
  process.env.FAILURE_TRIAGER_MODEL ?? "claude-sonnet-5-5";

export interface LlmMessage {
  role: "user" | "assistant";
  content: string;
}

export interface LlmClientOptions {
  apiKey?: string;
  model?: string;
  maxTokens?: number;
  /** Per-request timeout (ms). Default 60_000. */
  timeoutMs?: number;
  /** Transport retries on transient errors. Default 3. */
  maxRetries?: number;
  /** Base backoff delay (ms). Default 500. */
  baseDelayMs?: number;
}

/** Minimal interface the triager depends on — makes it trivial to fake in tests. */
export interface LlmClient {
  complete(system: string, messages: LlmMessage[]): Promise<string>;
}

/** Errors worth retrying: timeouts, rate limits, and 5xx from the API. */
export function isRetryableError(error: unknown): boolean {
  if (error instanceof TimeoutError) return true;
  if (error instanceof Anthropic.APIError) {
    const status = error.status;
    return status === 408 || status === 429 || (status !== undefined && status >= 500);
  }
  // Network-level fetch failures.
  if (error instanceof Error && /fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND/i.test(error.message)) {
    return true;
  }
  return false;
}

/**
 * Reads ANTHROPIC_API_KEY from the environment (never hard-coded). Throws a
 * clear error if it is missing so the CLI/reporter can surface it.
 */
export function createClaudeClient(options: LlmClientOptions = {}): LlmClient {
  const apiKey = options.apiKey ?? process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error(
      "ANTHROPIC_API_KEY is not set. Export it in your environment (never hard-code it).",
    );
  }

  const model = options.model ?? DEFAULT_MODEL;
  const maxTokens = options.maxTokens ?? 1024;
  const timeoutMs = options.timeoutMs ?? 60_000;
  const maxRetries = options.maxRetries ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 500;

  const anthropic = new Anthropic({ apiKey, maxRetries: 0 });

  return {
    async complete(system: string, messages: LlmMessage[]): Promise<string> {
      return withRetry(
        () =>
          withTimeout(timeoutMs, (signal) =>
            anthropic.messages
              .create(
                {
                  model,
                  max_tokens: maxTokens,
                  system,
                  messages: messages.map((m) => ({
                    role: m.role,
                    content: m.content,
                  })),
                },
                { signal },
              )
              .then(extractText),
          ),
        {
          maxRetries,
          baseDelayMs,
          isRetryable: isRetryableError,
        },
      );
    },
  };
}

function extractText(message: Anthropic.Message): string {
  return message.content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("")
    .trim();
}
