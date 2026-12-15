import { describe, it, expect } from "vitest";
import { triage } from "../src/triager.js";
import type { LlmClient, LlmMessage } from "../src/claude.js";

const VALID_JSON = JSON.stringify({
  category: "flaky_timing",
  confidence: 0.6,
  explanation: "The banner renders after a delay but the test waits only 500ms.",
  bugReport: {
    title: "Welcome banner assertion times out",
    steps: ["Load the page", "Wait for the banner"],
    expected: "Banner is visible",
    actual: "Banner is still hidden at 500ms",
    severity: "medium",
  },
});

/** A scripted client that returns queued responses and records calls. */
function scriptedClient(responses: string[]): LlmClient & {
  calls: LlmMessage[][];
} {
  const calls: LlmMessage[][] = [];
  let i = 0;
  return {
    calls,
    async complete(_system: string, messages: LlmMessage[]): Promise<string> {
      calls.push(messages);
      const r = responses[i] ?? responses[responses.length - 1]!;
      i++;
      return r;
    },
  };
}

describe("triage", () => {
  it("returns a validated result on first success", async () => {
    const client = scriptedClient([VALID_JSON]);
    const outcome = await triage(client, "some failure output");
    expect(outcome.repaired).toBe(false);
    expect(outcome.result.category).toBe("flaky_timing");
    expect(client.calls).toHaveLength(1);
  });

  it("repairs once when the first output is unparseable", async () => {
    const client = scriptedClient(["not json at all", VALID_JSON]);
    const outcome = await triage(client, "failure output");
    expect(outcome.repaired).toBe(true);
    expect(client.calls).toHaveLength(2);
    // The repair call must include the assistant's bad output and an error note.
    const repairMessages = client.calls[1]!;
    expect(repairMessages.some((m) => m.role === "assistant")).toBe(true);
    expect(repairMessages[repairMessages.length - 1]!.content).toMatch(/could not be parsed/i);
  });

  it("throws if the output is still invalid after the repair retry", async () => {
    const client = scriptedClient(["garbage", "still garbage"]);
    await expect(triage(client, "failure output")).rejects.toThrow();
    expect(client.calls).toHaveLength(2); // exactly one repair, no more
  });

  it("flags trimmed input", async () => {
    const client = scriptedClient([VALID_JSON]);
    const huge = "x".repeat(100_000);
    const outcome = await triage(client, huge, { tokenBudget: 100 });
    expect(outcome.trimmed).toBe(true);
  });

  it("rejects empty input without calling the model", async () => {
    const client = scriptedClient([VALID_JSON]);
    await expect(triage(client, "   ")).rejects.toThrow(/empty/i);
    expect(client.calls).toHaveLength(0);
  });

  it("passes context into the prompt", async () => {
    const client = scriptedClient([VALID_JSON]);
    await triage(client, "failure output", {
      context: { testTitle: "my test", file: "a.spec.ts" },
    });
    expect(client.calls[0]![0]!.content).toContain("my test");
    expect(client.calls[0]![0]!.content).toContain("a.spec.ts");
  });
});
