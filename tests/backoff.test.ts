import { describe, it, expect, vi } from "vitest";
import { withRetry, withTimeout, TimeoutError } from "../src/backoff.js";

const noSleep = () => Promise.resolve();

describe("withRetry", () => {
  it("returns immediately on success", async () => {
    const fn = vi.fn().mockResolvedValue("ok");
    const result = await withRetry(fn, { sleep: noSleep });
    expect(result).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("retries transient failures then succeeds", async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error("boom"))
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValue("ok");
    const result = await withRetry(fn, { sleep: noSleep, random: () => 0 });
    expect(result).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("gives up after maxRetries and rethrows the last error", async () => {
    const fn = vi.fn().mockRejectedValue(new Error("always"));
    await expect(
      withRetry(fn, { maxRetries: 2, sleep: noSleep }),
    ).rejects.toThrow("always");
    expect(fn).toHaveBeenCalledTimes(3); // 1 + 2 retries
  });

  it("does not retry when isRetryable returns false", async () => {
    const fn = vi.fn().mockRejectedValue(new Error("fatal"));
    await expect(
      withRetry(fn, { sleep: noSleep, isRetryable: () => false }),
    ).rejects.toThrow("fatal");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("fires onRetry with increasing attempt numbers", async () => {
    const onRetry = vi.fn();
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error("x"))
      .mockResolvedValue("ok");
    await withRetry(fn, { sleep: noSleep, random: () => 0.5, onRetry });
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onRetry.mock.calls[0]![0].attempt).toBe(1);
  });
});

describe("withTimeout", () => {
  it("resolves when the function finishes in time", async () => {
    const result = await withTimeout(1000, async () => "fast");
    expect(result).toBe("fast");
  });

  it("rejects with TimeoutError when too slow", async () => {
    await expect(
      withTimeout(20, () => new Promise((resolve) => setTimeout(() => resolve("late"), 200))),
    ).rejects.toBeInstanceOf(TimeoutError);
  });

  it("aborts the signal on timeout", async () => {
    let aborted = false;
    await withTimeout(20, (signal) => {
      signal.addEventListener("abort", () => {
        aborted = true;
      });
      return new Promise((resolve) => setTimeout(() => resolve("late"), 200));
    }).catch(() => {});
    expect(aborted).toBe(true);
  });
});
