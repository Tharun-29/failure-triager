/**
 * Token-budget trimming for failure output.
 *
 * We don't ship a real tokenizer (keeps deps light and offline-testable); a
 * ~4 chars/token heuristic is accurate enough for budgeting a safety margin.
 * Failure output is front- and back-loaded with signal: the assertion/error
 * message is usually at the top, the originating frame often at the bottom.
 * So when we must cut, we keep a head and a tail and drop the middle.
 */

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

export interface TrimOptions {
  /** Fraction of the kept budget allocated to the head (0..1). Default 0.6. */
  headRatio?: number;
  /** Marker inserted where content was removed. */
  marker?: string;
}

export interface TrimResult {
  text: string;
  trimmed: boolean;
  originalTokens: number;
  finalTokens: number;
}

/**
 * Trim `input` so its estimated token count fits within `maxTokens`.
 * Returns the (possibly) trimmed text plus metadata for logging.
 */
export function trimToBudget(
  input: string,
  maxTokens: number,
  options: TrimOptions = {},
): TrimResult {
  const headRatio = clamp(options.headRatio ?? 0.6, 0, 1);
  const originalTokens = estimateTokens(input);

  if (maxTokens <= 0) {
    throw new Error(`maxTokens must be positive, got ${maxTokens}`);
  }

  if (originalTokens <= maxTokens) {
    return {
      text: input,
      trimmed: false,
      originalTokens,
      finalTokens: originalTokens,
    };
  }

  // Convert the token budget back into a character budget, leaving room for
  // the truncation marker.
  const budgetChars = maxTokens * 4;
  const headChars = Math.max(1, Math.floor(budgetChars * headRatio));
  const tailChars = Math.max(1, budgetChars - headChars);

  const head = input.slice(0, headChars);
  const tail = input.slice(input.length - tailChars);
  const omittedChars = input.length - head.length - tail.length;

  const marker =
    options.marker ??
    `\n\n... [trimmed ${omittedChars} chars / ~${estimateTokens(
      " ".repeat(omittedChars),
    )} tokens to fit budget] ...\n\n`;

  const text = `${head}${marker}${tail}`;

  return {
    text,
    trimmed: true,
    originalTokens,
    finalTokens: estimateTokens(text),
  };
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}
