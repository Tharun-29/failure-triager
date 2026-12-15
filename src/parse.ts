import { TriageResult } from "./schema.js";

/**
 * Raised when the model's output cannot be turned into a valid TriageResult.
 * The `.message` is deliberately descriptive because it is fed straight back
 * to the model in the single repair retry.
 */
export class TriageParseError extends Error {
  /** The raw text we failed to parse, for logging. */
  readonly raw: string;
  constructor(message: string, raw: string) {
    super(message);
    this.name = "TriageParseError";
    this.raw = raw;
  }
}

/**
 * Pull a JSON object out of a model response. Handles three common shapes:
 *   1. a bare JSON object
 *   2. a ```json fenced block
 *   3. a JSON object embedded in surrounding prose
 * We find the first balanced top-level object rather than a greedy
 * first-`{`-to-last-`}` slice, which breaks on trailing prose containing braces.
 */
export function extractJsonObject(text: string): string {
  if (!text) throw new TriageParseError("Model returned empty output.", text);

  // Prefer a fenced block if present.
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const haystack = fence?.[1] ?? text;

  const start = haystack.indexOf("{");
  if (start === -1) {
    throw new TriageParseError(
      "No JSON object found in model output (no opening brace).",
      text,
    );
  }

  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < haystack.length; i++) {
    const ch = haystack[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === "\\") {
      escape = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return haystack.slice(start, i + 1);
      }
    }
  }
  throw new TriageParseError(
    "JSON object in model output is not balanced (unterminated).",
    text,
  );
}

/**
 * The core guard: extract JSON, JSON.parse it, then validate against the
 * TriageResult schema. Throws TriageParseError with a model-friendly message
 * on any failure.
 */
export function parseTriageResponse(text: string): TriageResult {
  const json = extractJsonObject(text);

  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new TriageParseError(`Output is not valid JSON: ${detail}`, text);
  }

  const result = TriageResult.safeParse(data);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("\n");
    throw new TriageParseError(
      `JSON did not match the required schema:\n${issues}`,
      text,
    );
  }
  return result.data;
}
