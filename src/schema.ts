import { z } from "zod";

/**
 * Root-cause categories the triager classifies a failure into.
 * Kept deliberately small and mutually exclusive so the model has to commit.
 */
export const RootCauseCategory = z.enum([
  "product_bug", // the application under test is wrong
  "test_bug", // the test itself is wrong (bad selector, wrong assertion, etc.)
  "flaky_timing", // race condition / missing wait / timeout-sensitive
  "environment", // infra, network, browser, CI, missing dep, config
  "test_data", // fixtures, seed data, or external data state is wrong
]);
export type RootCauseCategory = z.infer<typeof RootCauseCategory>;

export const Severity = z.enum(["critical", "high", "medium", "low"]);
export type Severity = z.infer<typeof Severity>;

export const BugReport = z.object({
  title: z.string().min(1).max(160),
  steps: z.array(z.string().min(1)).min(1).max(12),
  expected: z.string().min(1),
  actual: z.string().min(1),
  severity: Severity,
});
export type BugReport = z.infer<typeof BugReport>;

/**
 * The full, validated triage result. This is the contract the model must
 * satisfy; anything that does not parse against it triggers the repair retry.
 */
export const TriageResult = z.object({
  category: RootCauseCategory,
  confidence: z.number().min(0).max(1),
  explanation: z.string().min(1).max(2000),
  bugReport: BugReport,
});
export type TriageResult = z.infer<typeof TriageResult>;

/**
 * A human/LLM-readable description of the expected JSON shape, injected into
 * the prompt. Hand-written (rather than generated) so we control the wording
 * and the examples the model sees.
 */
export const SCHEMA_DESCRIPTION = `Return ONLY a single JSON object, no prose, no markdown fences, matching this shape:

{
  "category": one of ["product_bug","test_bug","flaky_timing","environment","test_data"],
  "confidence": number between 0 and 1 (your confidence in the category),
  "explanation": string, 1-4 sentences explaining the likely root cause,
  "bugReport": {
    "title": string, concise one-line summary (<= 160 chars),
    "steps": array of strings, the steps to reproduce (1-12 items),
    "expected": string, what should have happened,
    "actual": string, what actually happened,
    "severity": one of ["critical","high","medium","low"]
  }
}

Category guidance:
- product_bug: the application under test behaved incorrectly.
- test_bug: the test is wrong (stale selector, wrong assertion, bad setup).
- flaky_timing: race/timeout-sensitive; passes sometimes (missing await/wait).
- environment: infra/network/browser/CI/config/missing dependency.
- test_data: fixtures, seeded data, or external data state is wrong.`;
