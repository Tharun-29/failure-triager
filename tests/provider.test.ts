import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { resolveProvider } from "../src/provider.js";

describe("resolveProvider", () => {
  const saved = { ...process.env };

  beforeEach(() => {
    delete process.env.TRIAGER_PROVIDER;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
  });

  afterEach(() => {
    process.env = { ...saved };
  });

  it("honors an explicit provider", () => {
    expect(resolveProvider("gemini")).toBe("gemini");
    expect(resolveProvider("claude")).toBe("claude");
  });

  it("explicit wins over env", () => {
    process.env.TRIAGER_PROVIDER = "gemini";
    expect(resolveProvider("claude")).toBe("claude");
  });

  it("reads TRIAGER_PROVIDER when no explicit value", () => {
    process.env.TRIAGER_PROVIDER = "gemini";
    expect(resolveProvider()).toBe("gemini");
  });

  it("defaults to gemini when a Gemini key is present", () => {
    process.env.GEMINI_API_KEY = "x";
    expect(resolveProvider()).toBe("gemini");
  });

  it("defaults to claude when nothing points elsewhere", () => {
    expect(resolveProvider()).toBe("claude");
  });

  it("throws on an unknown provider", () => {
    expect(() => resolveProvider("llama")).toThrow(/unknown provider/i);
  });
});
