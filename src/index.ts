export { triage, DEFAULT_TOKEN_BUDGET } from "./triager.js";
export type { TriageOptions, TriageOutcome } from "./triager.js";

export {
  createClaudeClient,
  isRetryableError,
  DEFAULT_MODEL,
} from "./claude.js";
export type { LlmClient, LlmClientOptions, LlmMessage } from "./claude.js";

export {
  createGeminiClient,
  isRetryableGeminiError,
  GeminiApiError,
  DEFAULT_GEMINI_MODEL,
} from "./gemini.js";

export { createClient, resolveProvider } from "./provider.js";
export type { Provider, CreateClientOptions } from "./provider.js";

export { parseTriageResponse, extractJsonObject, TriageParseError } from "./parse.js";
export { trimToBudget, estimateTokens } from "./trim.js";
export { withRetry, withTimeout, TimeoutError } from "./backoff.js";

export {
  TriageResult,
  BugReport,
  RootCauseCategory,
  Severity,
  SCHEMA_DESCRIPTION,
} from "./schema.js";
export type {
  TriageResult as TriageResultType,
  BugReport as BugReportType,
  RootCauseCategory as RootCauseCategoryType,
  Severity as SeverityType,
} from "./schema.js";

export { formatTriage } from "./format.js";
