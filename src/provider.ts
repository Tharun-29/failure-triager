import { createClaudeClient } from "./claude.js";
import { createGeminiClient } from "./gemini.js";
import type { LlmClient, LlmClientOptions } from "./claude.js";

export type Provider = "claude" | "gemini";

export interface CreateClientOptions extends LlmClientOptions {
  /** Force a provider. If omitted, resolved from env (see resolveProvider). */
  provider?: string;
}

/**
 * Decide which provider to use:
 *   1. an explicit value ("claude" | "gemini"), else
 *   2. the TRIAGER_PROVIDER env var, else
 *   3. Gemini if a GEMINI/GOOGLE key is present (and no explicit Claude choice), else
 *   4. Claude (the default).
 */
export function resolveProvider(explicit?: string): Provider {
  const candidate = explicit ?? process.env.TRIAGER_PROVIDER;
  if (candidate === "claude" || candidate === "gemini") return candidate;
  if (candidate) {
    throw new Error(
      `Unknown provider "${candidate}". Use "claude" or "gemini".`,
    );
  }
  if (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY) return "gemini";
  return "claude";
}

/** Create an LlmClient for the resolved provider. */
export function createClient(options: CreateClientOptions = {}): LlmClient {
  const provider = resolveProvider(options.provider);
  return provider === "gemini"
    ? createGeminiClient(options)
    : createClaudeClient(options);
}
