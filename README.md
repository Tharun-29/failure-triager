# failure-triager

[![CI](https://github.com/Tharun-29/failure-triager/actions/workflows/ci.yml/badge.svg)](https://github.com/Tharun-29/failure-triager/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Triage a failed test's output with an LLM — **Claude** or **Gemini** (Gemini has
a free tier). Feed it a Playwright error, a stack trace, or a trace excerpt and
it returns:

1. **A root-cause category** — `product_bug` · `test_bug` · `flaky_timing` · `environment` · `test_data`
2. **A short explanation** of the likely cause
3. **A bug-report draft** — title, steps, expected vs. actual, severity guess

It ships as a **CLI** (`triage <file>`) and as a **Playwright reporter** that
triages failures automatically after a run.

---

## Demo

Running the bundled failing suite (`npm run sample:test`) triages each failure.
For the sample "add to cart" test — a button wired to no handler — the output is:

```text
### checkout demo › adds an item to the cart
sample/tests/demo.spec.ts

Category: Product bug  (84% confidence)

Why: The "Add to cart" button has no click handler, so the counter never
updates when the button is clicked. The application, not the test, is wrong.

Bug report draft
- Title:    Add to cart does not increment the item counter
- Severity: high
- Steps:
    1. Open the checkout page
    2. Click "Add to cart"
    3. Observe the cart counter
- Expected: The counter shows 1
- Actual:   The counter stays at 0
```

> _Want an animated version? Record `npm run sample:test` and drop a GIF at
> `docs/demo.gif`, then reference it here._

---

## Install

```bash
npm install
npm run build
```

Set the API key for whichever provider you want (read from the environment —
**never hard-coded**):

```bash
# Free option — get a key at https://aistudio.google.com/apikey (no billing)
export GEMINI_API_KEY=...

# Or Claude (pay-as-you-go)
export ANTHROPIC_API_KEY=sk-ant-...
```

The provider is auto-selected: **Gemini if `GEMINI_API_KEY` is set, otherwise
Claude.** Force it with `--provider claude|gemini` or `TRIAGER_PROVIDER`. See
[`.env.example`](.env.example) for all overrides.

---

## CLI usage

```bash
# Triage a file containing a failure's output
npx failure-triage path/to/error.txt

# Or pipe output in
cat error.txt | npx failure-triage -

# Raw validated JSON (for piping into other tools)
npx failure-triage error.txt --json

# Pick a provider / model / token budget explicitly
npx failure-triage error.txt --provider gemini
npx failure-triage error.txt --provider claude --model claude-haiku-5-5 --budget 4000
```

During development you can skip the build and run the TypeScript directly:

```bash
npm run triage -- path/to/error.txt
```

Exit codes: `0` success · `1` bad input/usage/missing key · `2` triage failed.

---

## Playwright reporter

Add the reporter to your `playwright.config.ts` (after building, or publish the
package and reference it by name):

```ts
export default defineConfig({
  reporter: [
    ["list"],
    ["failure-triager/reporter", { maxFailures: 5 }],
  ],
});
```

After a run it triages up to `maxFailures` failing tests, prints each triage,
and writes `triage-report.json` and `triage-report.md`.

Each test is triaged at most once, using its last failed attempt. Tests that pass
on retry and tests marked `test.fail()` that fail as expected are skipped.

**Graceful degradation:** if the provider API key is missing, or an individual
triage call throws, the reporter logs a note and the test run is unaffected —
triage never turns a green run red or masks a real failure.

Reporter options:

| option           | default                         | meaning                             |
| ---------------- | ------------------------------- | ----------------------------------- |
| `maxFailures`    | `FAILURE_TRIAGER_MAX_FAILURES`/5 | cap on failures triaged per run     |
| `tokenBudget`    | `FAILURE_TRIAGER_TOKEN_BUDGET`/6000 | input trim budget per failure    |
| `provider`       | env-resolved (gemini/claude)    | `"claude"` or `"gemini"`            |
| `model`          | provider default                | model id for the chosen provider    |
| `jsonOutput`     | `triage-report.json`            | JSON report path                    |
| `markdownOutput` | `triage-report.md`              | Markdown report path                |

---

## Try the bundled demo

A self-contained failing suite lives in [`sample/`](sample/). It renders its own
HTML with `page.setContent()` — no server or network needed — and fails three
ways (a product bug, a flaky timeout, and a stale assertion).

```bash
npm run build
npm run sample:install   # downloads Chromium (first time only)
export GEMINI_API_KEY=...   # free key, or use ANTHROPIC_API_KEY instead
npm run sample:test
```

The run fails (by design) and the reporter prints a triage for each failure,
plus `triage-report.json` / `triage-report.md`.

---

## How it works / design choices

```
raw failure text
      │
      ▼
 trimToBudget ───────────► token-budget guard (head + tail kept, middle dropped)
      │
      ▼
 client.complete ───────► Claude OR Gemini call, wrapped in timeout + backoff
      │
      ▼
 parseTriageResponse ───► extract JSON → JSON.parse → zod schema validation
      │          │
      │   invalid? one repair retry: feed the exact parse error back to the model
      ▼
 TriageResult (validated)
```

- **Schema-validated output.** The contract is a [zod](https://zod.dev) schema
  ([`src/schema.ts`](src/schema.ts)); a hand-written description of it is injected
  into the prompt. Nothing leaves the library unless it matches the schema.
- **One repair retry on bad output.** If the first response fails to extract,
  parse, or validate, we send a single follow-up containing the model's own
  output and the exact error, asking for corrected JSON. Exactly one retry —
  no unbounded loops ([`src/triager.ts`](src/triager.ts)).
- **Separate transport retries.** Network flakiness (timeouts, 429s, 5xx) is
  handled independently with full-jitter exponential backoff and a per-request
  timeout that actually `abort()`s the request ([`src/backoff.ts`](src/backoff.ts)).
  The two retry concerns are kept apart so neither masks the other.
- **Token-budget trimming.** We don't bundle a tokenizer; a ~4-chars/token
  heuristic budgets a safety margin. When trimming is needed we keep a head and
  a tail (where the assertion and the originating frame live) and drop the
  middle, leaving a marker ([`src/trim.ts`](src/trim.ts)).
- **Robust JSON extraction.** The parser finds the first *balanced* top-level
  object (brace-matching that ignores braces inside strings), so trailing prose
  or `}` characters don't break it ([`src/parse.ts`](src/parse.ts)).
- **Dependency-light, injectable core.** `triage()` takes an `LlmClient`
  interface, so the whole flow is unit-tested with a scripted fake and no
  network. API keys are read only from the environment, never hard-coded.
- **Pluggable providers.** The same `LlmClient` interface backs both the Claude
  client ([`src/claude.ts`](src/claude.ts), official SDK) and a dependency-free
  Gemini client ([`src/gemini.ts`](src/gemini.ts), REST via `fetch`). Everything
  downstream — trimming, parsing, retries, the reporter — is provider-agnostic.
- **Reporter never breaks the build.** All triage work in the reporter is
  wrapped so failures degrade to a log line.

---

## Tests

Unit tests cover the guards — trimming, JSON extraction + schema validation,
backoff/timeout, and the triage orchestration (including the repair retry) with
a faked client. No API key or network needed.

```bash
npm test
```

---

## What it delivered

- ✅ Takes failed-test output (Playwright error / stack trace / trace excerpt).
- ✅ Sends it to an LLM (Claude, or Gemini incl. free tier) and returns
  **(1)** root-cause category, **(2)** a short explanation, **(3)** a bug-report
  draft with severity guess.
- ✅ **Structured JSON output validated against a schema** (zod).
- ✅ **One retry with the parse error** fed back on bad output.
- ✅ **Timeout with exponential backoff** for transport errors.
- ✅ **Input trimmed to a token budget** (head + tail preserved).
- ✅ **CLI** — `triage <file>` (also stdin, `--json`, `--provider`, `--model`, `--budget`).
- ✅ **Playwright reporter hook** that triages failures after a run.
- ✅ **Sample failing Playwright suite** to demo it.
- ✅ **Unit tests for the guards.**
- ✅ **README** with demo GIF placeholder, design choices, and this section.
- ✅ API key read from the environment; never hard-coded.

---

## License

MIT
