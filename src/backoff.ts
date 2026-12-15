/**
 * Generic retry-with-exponential-backoff used to wrap network calls to the
 * Claude API. Separate from the "one repair retry" on bad JSON output — this
 * handles transient transport failures (timeouts, 429s, 5xx).
 */

export interface RetryOptions {
  /** Number of retries AFTER the first attempt. Default 3. */
  maxRetries?: number;
  /** Base delay in ms for the first backoff. Default 500. */
  baseDelayMs?: number;
  /** Cap on any single delay. Default 8000. */
  maxDelayMs?: number;
  /** Decide whether an error is worth retrying. Default: retry everything. */
  isRetryable?: (error: unknown) => boolean;
  /** Injectable sleep (tests pass a no-op). Default real setTimeout. */
  sleep?: (ms: number) => Promise<void>;
  /** Injectable jitter in [0,1). Default Math.random. */
  random?: () => number;
  /** Optional hook fired before each retry. */
  onRetry?: (info: { attempt: number; delayMs: number; error: unknown }) => void;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const maxRetries = options.maxRetries ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 500;
  const maxDelayMs = options.maxDelayMs ?? 8000;
  const isRetryable = options.isRetryable ?? (() => true);
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn(attempt);
    } catch (error) {
      lastError = error;
      if (attempt === maxRetries || !isRetryable(error)) {
        throw error;
      }
      // Exponential backoff with full jitter.
      const exp = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
      const delayMs = Math.floor(random() * exp);
      options.onRetry?.({ attempt: attempt + 1, delayMs, error });
      await sleep(delayMs);
    }
  }
  // Unreachable, but satisfies the type checker.
  throw lastError;
}

/** A timeout error distinct from the SDK's own errors. */
export class TimeoutError extends Error {
  constructor(ms: number) {
    super(`Operation timed out after ${ms}ms`);
    this.name = "TimeoutError";
  }
}

/**
 * Race a promise-returning function against a timeout. `fn` receives an
 * AbortSignal so the underlying request can actually be cancelled.
 */
export async function withTimeout<T>(
  ms: number,
  fn: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new TimeoutError(ms));
    }, ms);
  });
  try {
    return await Promise.race([fn(controller.signal), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
