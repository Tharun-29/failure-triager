import { writeFileSync } from "node:fs";
import type {
  FullConfig,
  Reporter,
  TestCase,
  TestResult,
} from "@playwright/test/reporter";
import type { LlmClient } from "./claude.js";
import { createClient } from "./provider.js";
import { triage, TriageOutcome } from "./triager.js";
import { formatTriage } from "./format.js";
import { TriageResult } from "./schema.js";

export interface TriageReporterOptions {
  /** Max failures to triage per run (cost guard). Default: env or 5. */
  maxFailures?: number;
  /** Token budget per failure. Default: triager default. */
  tokenBudget?: number;
  /** Provider override ("claude" | "gemini"). Default: env-resolved. */
  provider?: string;
  /** Model override. */
  model?: string;
  /** Where to write the JSON report. Default: triage-report.json. */
  jsonOutput?: string;
  /** Where to write the Markdown report. Default: triage-report.md. */
  markdownOutput?: string;
  /** Inject a client (tests). Default: real Claude client. */
  client?: LlmClient;
}

interface Failure {
  test: TestCase;
  result: TestResult;
  output: string;
}

interface ReportEntry {
  test: string;
  file: string;
  result: TriageResult;
  repaired: boolean;
  trimmed: boolean;
}

/**
 * A Playwright reporter that triages failing tests after a run completes.
 * Degrades gracefully: if the provider API key is missing or a triage call
 * throws, it logs a note and never fails the run itself.
 *
 * Wire it up in playwright.config.ts:
 *   reporter: [["list"], ["failure-triager/reporter"]]
 */
export default class TriageReporter implements Reporter {
  /** Latest failed attempt per test, so retries do not count as extra failures. */
  private readonly failedAttempts = new Map<TestCase, Failure>();
  private readonly options: TriageReporterOptions;

  constructor(options: TriageReporterOptions = {}) {
    this.options = options;
  }

  onBegin(_config: FullConfig): void {
    // no-op; collection happens in onTestEnd
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    if (result.status === "failed" || result.status === "timedOut") {
      this.failedAttempts.set(test, {
        test,
        result,
        output: collectOutput(test, result),
      });
    }
  }

  async onEnd(): Promise<void> {
    // Only settled once all retries are done: drops tests that passed on retry
    // ("flaky") and test.fail() tests that failed as intended ("expected").
    const failures = [...this.failedAttempts.values()].filter(
      ({ test }) => test.outcome() === "unexpected",
    );
    if (failures.length === 0) return;

    const max =
      this.options.maxFailures ??
      Number(process.env.FAILURE_TRIAGER_MAX_FAILURES ?? 5);

    let client: LlmClient;
    try {
      client =
        this.options.client ??
        createClient({ provider: this.options.provider, model: this.options.model });
    } catch (err) {
      process.stdout.write(
        `\n[failure-triager] Skipping triage: ${err instanceof Error ? err.message : String(err)}\n`,
      );
      return;
    }

    const toTriage = failures.slice(0, max);
    process.stdout.write(
      `\n[failure-triager] Triaging ${toTriage.length} of ${failures.length} failure(s)...\n`,
    );

    const entries: ReportEntry[] = [];
    for (const failure of toTriage) {
      const title = failure.test.titlePath().slice(1).join(" › ");
      const file = failure.test.location.file;
      try {
        const outcome: TriageOutcome = await triage(client, failure.output, {
          tokenBudget: this.options.tokenBudget,
          context: {
            testTitle: title,
            file,
            project: failure.test.parent.project()?.name,
          },
        });
        entries.push({
          test: title,
          file,
          result: outcome.result,
          repaired: outcome.repaired,
          trimmed: outcome.trimmed,
        });
        process.stdout.write("\n" + formatTriage(outcome.result, { testTitle: title, file }) + "\n");
      } catch (err) {
        process.stdout.write(
          `\n[failure-triager] Could not triage "${title}": ${err instanceof Error ? err.message : String(err)}\n`,
        );
      }
    }

    if (entries.length > 0) this.writeReports(entries);
  }

  private writeReports(entries: ReportEntry[]): void {
    const jsonPath = this.options.jsonOutput ?? "triage-report.json";
    const mdPath = this.options.markdownOutput ?? "triage-report.md";

    try {
      writeFileSync(jsonPath, JSON.stringify(entries, null, 2) + "\n", "utf8");
      const md = [
        "# Failure triage report",
        "",
        ...entries.map((e) =>
          formatTriage(e.result, { testTitle: e.test, file: e.file }),
        ),
      ].join("\n\n");
      writeFileSync(mdPath, md + "\n", "utf8");
      process.stdout.write(
        `\n[failure-triager] Wrote ${jsonPath} and ${mdPath}\n`,
      );
    } catch (err) {
      process.stdout.write(
        `\n[failure-triager] Could not write report: ${err instanceof Error ? err.message : String(err)}\n`,
      );
    }
  }
}

/** Assemble the useful failure text from a Playwright TestResult. */
function collectOutput(test: TestCase, result: TestResult): string {
  const parts: string[] = [];
  for (const error of result.errors) {
    if (error.message) parts.push(error.message);
    if (error.stack && error.stack !== error.message) parts.push(error.stack);
    if (error.snippet) parts.push(error.snippet);
  }
  // Fall back to stdout/stderr if no structured error was captured.
  if (parts.length === 0) {
    const io = [...result.stdout, ...result.stderr]
      .map((c) => (typeof c === "string" ? c : c.toString("utf8")))
      .join("");
    if (io.trim()) parts.push(io);
  }
  if (parts.length === 0) {
    parts.push(`Test "${test.title}" ended with status ${result.status} and no captured error output.`);
  }
  return parts.join("\n\n");
}
