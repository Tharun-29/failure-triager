import { describe, it, expect } from "vitest";
import { estimateTokens, trimToBudget } from "../src/trim.js";

describe("estimateTokens", () => {
  it("returns 0 for empty input", () => {
    expect(estimateTokens("")).toBe(0);
  });

  it("estimates ~4 chars per token", () => {
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("abcde")).toBe(2); // ceil(5/4)
  });
});

describe("trimToBudget", () => {
  it("passes short input through untouched", () => {
    const input = "short failure output";
    const r = trimToBudget(input, 1000);
    expect(r.trimmed).toBe(false);
    expect(r.text).toBe(input);
    expect(r.finalTokens).toBe(r.originalTokens);
  });

  it("trims long input and keeps a head and a tail", () => {
    const head = "HEAD_START" + "a".repeat(400);
    const tail = "z".repeat(400) + "TAIL_END";
    const input = head + "MIDDLE".repeat(2000) + tail;

    const r = trimToBudget(input, 100); // 100 tokens ~ 400 chars budget
    expect(r.trimmed).toBe(true);
    expect(r.text.startsWith("HEAD_START")).toBe(true);
    expect(r.text.endsWith("TAIL_END")).toBe(true);
    expect(r.text).toContain("trimmed");
    expect(r.finalTokens).toBeLessThan(r.originalTokens);
  });

  it("respects headRatio", () => {
    const input = "x".repeat(10000);
    const headHeavy = trimToBudget(input, 100, { headRatio: 0.9 });
    const tailHeavy = trimToBudget(input, 100, { headRatio: 0.1 });
    // Both are the same char, so compare where the marker sits.
    const headLenBig = headHeavy.text.indexOf("...");
    const headLenSmall = tailHeavy.text.indexOf("...");
    expect(headLenBig).toBeGreaterThan(headLenSmall);
  });

  it("uses a custom marker", () => {
    const input = "y".repeat(10000);
    const r = trimToBudget(input, 50, { marker: "<<CUT>>" });
    expect(r.text).toContain("<<CUT>>");
  });

  it("throws on a non-positive budget", () => {
    expect(() => trimToBudget("abc", 0)).toThrow();
    expect(() => trimToBudget("abc", -5)).toThrow();
  });
});
