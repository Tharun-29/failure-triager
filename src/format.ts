import { TriageResult } from "./schema.js";

const CATEGORY_LABEL: Record<string, string> = {
  product_bug: "Product bug",
  test_bug: "Test bug",
  flaky_timing: "Flaky / timing",
  environment: "Environment",
  test_data: "Test data",
};

/** Render a triage result as a readable Markdown block (used by CLI + reporter). */
export function formatTriage(
  result: TriageResult,
  meta?: { testTitle?: string; file?: string },
): string {
  const lines: string[] = [];
  const label = CATEGORY_LABEL[result.category] ?? result.category;
  const confidencePct = Math.round(result.confidence * 100);

  if (meta?.testTitle) lines.push(`### ${meta.testTitle}`);
  if (meta?.file) lines.push(`_${meta.file}_`);
  if (meta?.testTitle || meta?.file) lines.push("");

  lines.push(`**Category:** ${label}  (${confidencePct}% confidence)`);
  lines.push("");
  lines.push(`**Why:** ${result.explanation}`);
  lines.push("");
  lines.push("**Bug report draft**");
  lines.push(`- **Title:** ${result.bugReport.title}`);
  lines.push(`- **Severity:** ${result.bugReport.severity}`);
  lines.push(`- **Steps:**`);
  result.bugReport.steps.forEach((s, i) => lines.push(`  ${i + 1}. ${s}`));
  lines.push(`- **Expected:** ${result.bugReport.expected}`);
  lines.push(`- **Actual:** ${result.bugReport.actual}`);

  return lines.join("\n");
}
