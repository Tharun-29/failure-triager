import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestCase, TestResult } from "@playwright/test/reporter";
import TriageReporter from "../src/reporter.js";
import type { LlmMessage } from "../src/claude.js";

const VALID_JSON = JSON.stringify({
  category: "product_bug",
  confidence: 0.8,
  explanation: "The button has no handler.",
  bugReport: {
    title: "Button does nothing",
    steps: ["Click the button"],
    expected: "Counter is 1",
    actual: "Counter is 0",
    severity: "high",
  },
});

type Outcome = ReturnType<TestCase["outcome"]>;

function fakeTest(title: string, outcome: Outcome): TestCase {
  return {
    title,
    titlePath: () => ["", title],
    location: { file: "demo.spec.ts", line: 1, column: 1 },
    parent: { project: () => ({ name: "chromium" }) },
    outcome: () => outcome,
  } as unknown as TestCase;
}

function fakeResult(status: TestResult["status"], message = ""): TestResult {
  return {
    status,
    errors: message ? [{ message }] : [],
    stdout: [],
    stderr: [],
  } as unknown as TestResult;
}

describe("TriageReporter", () => {
  let dir: string;
  let prompts: string[];

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "failure-triager-"));
    prompts = [];
    vi.spyOn(process.stdout, "write").mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  function makeReporter(maxFailures = 5): TriageReporter {
    return new TriageReporter({
      maxFailures,
      jsonOutput: join(dir, "report.json"),
      markdownOutput: join(dir, "report.md"),
      client: {
        async complete(_system: string, messages: LlmMessage[]) {
          prompts.push(messages[0]!.content);
          return VALID_JSON;
        },
      },
    });
  }

  it("triages a retried test once, using its last failed attempt", async () => {
    const reporter = makeReporter();
    const test = fakeTest("always fails", "unexpected");
    reporter.onTestEnd(test, fakeResult("failed", "first attempt"));
    reporter.onTestEnd(test, fakeResult("timedOut", "second attempt"));
    await reporter.onEnd();

    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain("second attempt");
    expect(prompts[0]).not.toContain("first attempt");
    const report = JSON.parse(readFileSync(join(dir, "report.json"), "utf8"));
    expect(report).toHaveLength(1);
  });

  it("does not let retries use up maxFailures", async () => {
    const reporter = makeReporter(2);
    for (const title of ["one", "two"]) {
      const test = fakeTest(title, "unexpected");
      reporter.onTestEnd(test, fakeResult("failed", title));
      reporter.onTestEnd(test, fakeResult("failed", title));
    }
    await reporter.onEnd();

    expect(prompts.map((p) => p.split("\n")[0])).toEqual([
      "Test: one",
      "Test: two",
    ]);
  });

  it("skips tests that pass on retry and expected failures", async () => {
    const reporter = makeReporter();
    const flaky = fakeTest("flaky", "flaky");
    reporter.onTestEnd(flaky, fakeResult("failed", "boom"));
    reporter.onTestEnd(flaky, fakeResult("passed"));
    reporter.onTestEnd(
      fakeTest("known bug", "expected"),
      fakeResult("failed", "boom"),
    );
    await reporter.onEnd();

    expect(prompts).toHaveLength(0);
    expect(existsSync(join(dir, "report.json"))).toBe(false);
  });
});
