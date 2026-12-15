import { LlmClient, LlmMessage } from "./claude.js";
import { parseTriageResponse, TriageParseError } from "./parse.js";
import { SCHEMA_DESCRIPTION, TriageResult } from "./schema.js";
import { trimToBudget } from "./trim.js";

export const DEFAULT_TOKEN_BUDGET = Number(
  process.env.FAILURE_TRIAGER_TOKEN_BUDGET ?? 6000,
);

const SYSTEM_PROMPT = `You are a senior QA engineer triaging an automated test failure.
You are given the raw output of a failed test (Playwright error, stack trace, and/or trace excerpt).
Classify the most likely root cause, explain it briefly, and draft a bug report.
Be decisive: pick the single most likely category. If information is missing, infer reasonably and lower your confidence.
${SCHEMA_DESCRIPTION}`;

export interface TriageOptions {
  /** Token budget for the failure text (it is trimmed to fit). */
  tokenBudget?: number;
  /** Optional context (test title, file, suite) shown to the model. */
  context?: {
    testTitle?: string;
    file?: string;
    project?: string;
  };
}

export interface TriageOutcome {
  result: TriageResult;
  /** True if the first response failed to parse and a repair retry was used. */
  repaired: boolean;
  /** Whether the input was trimmed to fit the budget. */
  trimmed: boolean;
}

function buildUserContent(rawOutput: string, options: TriageOptions): string {
  const ctx = options.context;
  const header: string[] = [];
  if (ctx?.testTitle) header.push(`Test: ${ctx.testTitle}`);
  if (ctx?.file) header.push(`File: ${ctx.file}`);
  if (ctx?.project) header.push(`Project: ${ctx.project}`);
  const prefix = header.length ? `${header.join("\n")}\n\n` : "";
  return `${prefix}Failed test output:\n\n<<<OUTPUT\n${rawOutput}\nOUTPUT>>>`;
}

/**
 * Triage a single failure. Flow:
 *   1. Trim the raw output to the token budget (guard).
 *   2. Ask the model for JSON.
 *   3. Parse + validate (guard). On failure, do ONE repair retry that feeds the
 *      parse error back to the model. (Transport retries/backoff live in the client.)
 */
export async function triage(
  client: LlmClient,
  rawOutput: string,
  options: TriageOptions = {},
): Promise<TriageOutcome> {
  if (!rawOutput || !rawOutput.trim()) {
    throw new Error("Cannot triage empty failure output.");
  }

  const budget = options.tokenBudget ?? DEFAULT_TOKEN_BUDGET;
  const trimResult = trimToBudget(rawOutput, budget);
  const userContent = buildUserContent(trimResult.text, options);

  const messages: LlmMessage[] = [{ role: "user", content: userContent }];

  // First attempt.
  const firstText = await client.complete(SYSTEM_PROMPT, messages);
  try {
    const result = parseTriageResponse(firstText);
    return { result, repaired: false, trimmed: trimResult.trimmed };
  } catch (err) {
    if (!(err instanceof TriageParseError)) throw err;

    // One repair retry: show the model its own output and the exact error.
    const repairMessages: LlmMessage[] = [
      ...messages,
      { role: "assistant", content: firstText },
      {
        role: "user",
        content: `Your previous response could not be parsed.\n\nError:\n${err.message}\n\nReturn ONLY the corrected JSON object. No prose, no markdown fences.`,
      },
    ];
    const secondText = await client.complete(SYSTEM_PROMPT, repairMessages);
    const result = parseTriageResponse(secondText); // throws if still invalid
    return { result, repaired: true, trimmed: trimResult.trimmed };
  }
}
