import { describe, it, expect, afterEach, vi } from "vitest";
import { createGeminiClient } from "../src/gemini.js";

describe("createGeminiClient", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("sends a request the default model accepts", async () => {
    vi.stubEnv("GEMINI_MODEL", undefined);
    vi.resetModules();
    const { createGeminiClient: create } = await import("../src/gemini.js");
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ candidates: [{ content: { parts: [{ text: "{}" }] } }] }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await create({ apiKey: "test" }).complete("sys", [
      { role: "user", content: "hi" },
    ]);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toContain("/models/gemini-3.6-flash:generateContent");
    const { generationConfig } = JSON.parse(init.body as string);
    // Sampling parameters are deprecated from Gemini 3.5 on.
    expect(generationConfig).not.toHaveProperty("temperature");
    // Thinking tokens share this cap, so a small value truncates the JSON.
    expect(generationConfig.maxOutputTokens).toBeGreaterThanOrEqual(8192);
  });

  it("does not retry when the model returns no text", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({ candidates: [{ finishReason: "MAX_TOKENS" }] }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      createGeminiClient({ apiKey: "test" }).complete("sys", [
        { role: "user", content: "hi" },
      ]),
    ).rejects.toThrow(/MAX_TOKENS/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
