# failure-triager

[![CI](https://github.com/Tharun-29/failure-triager/actions/workflows/ci.yml/badge.svg)](https://github.com/Tharun-29/failure-triager/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Triage a failed test's output with the Claude API. Feed it a Playwright error,
a stack trace, or a trace excerpt and it returns:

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

Set your Claude API key (read from the environment — **never hard-coded**):

```bash
export ANTHROPIC_API_KEY=sk-ant-...
```

See [`.env.example`](.env.example) for optional overrides.

---

## CLI usage

```bash
# Triage a file containing a failure's output
npx failure-triage path/to/error.txt

# Or pipe output in
cat error.txt | npx failure-triage -

# Raw validated JSON (for piping into other tools)
npx failure-triage error.txt --json

# Override model / token budget
npx failure-triage error.txt --model claude-haiku-5-5 --budget 4000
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

**Graceful degradation:** if `ANTHROPIC_API_KEY` is missing, or an individual
triage call throws, the reporter logs a note and the test run is unaffected —
triage never turns a green run red or masks a real failure.

Reporter options:

| option           | default                         | meaning                             |
| ---------------- | ------------------------------- | ----------------------------------- |
| `maxFailures`    | `FAILURE_TRIAGER_MAX_FAILURES`/5 | cap on failures triaged per run     |
| `tokenBudget`    | `FAILURE_TRIAGER_TOKEN_BUDGET`/6000 | input trim budget per failure    |
| `model`          | `FAILURE_TRIAGER_MODEL`/sonnet  | Claude model id                     |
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
export ANTHROPIC_API_KEY=sk-ant-...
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
 client.complete ───────► Claude call wrapped in timeout + exponential backoff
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
  network. The API key is read only from `ANTHROPIC_API_KEY`.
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
- ✅ Sends it to the Claude API and returns **(1)** root-cause category,
  **(2)** a short explanation, **(3)** a bug-report draft with severity guess.
- ✅ **Structured JSON output validated against a schema** (zod).
- ✅ **One retry with the parse error** fed back on bad output.
- ✅ **Timeout with exponential backoff** for transport errors.
- ✅ **Input trimmed to a token budget** (head + tail preserved).
- ✅ **CLI** — `triage <file>` (also stdin, `--json`, `--model`, `--budget`).
- ✅ **Playwright reporter hook** that triages failures after a run.
- ✅ **Sample failing Playwright suite** to demo it.
- ✅ **Unit tests for the guards.**
- ✅ **README** with demo GIF placeholder, design choices, and this section.
- ✅ API key read from `ANTHROPIC_API_KEY`; never hard-coded.

---

## License

MIT
