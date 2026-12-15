#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { createClient } from "./provider.js";
import { triage, DEFAULT_TOKEN_BUDGET } from "./triager.js";
import { formatTriage } from "./format.js";

interface CliArgs {
  file?: string;
  json: boolean;
  model?: string;
  provider?: string;
  budget: number;
  help: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = { json: false, budget: DEFAULT_TOKEN_BUDGET, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case "-h":
      case "--help":
        args.help = true;
        break;
      case "--json":
        args.json = true;
        break;
      case "--model":
        args.model = argv[++i];
        break;
      case "--provider":
        args.provider = argv[++i];
        break;
      case "--budget":
        args.budget = Number(argv[++i]);
        break;
      default:
        if (a && !a.startsWith("-") && !args.file) args.file = a;
    }
  }
  return args;
}

const USAGE = `failure-triage — triage a failed test's output with an LLM.

Usage:
  failure-triage <file> [options]
  failure-triage -            # read failure output from stdin

Options:
  --json               Print the raw validated JSON instead of a formatted report.
  --provider <name>    "claude" or "gemini". Default: gemini if GEMINI_API_KEY is
                       set, otherwise claude. Can also set TRIAGER_PROVIDER.
  --model <id>         Override the model (provider-specific default otherwise).
  --budget <tokens>    Token budget the input is trimmed to (default: ${DEFAULT_TOKEN_BUDGET}).
  -h, --help           Show this help.

Environment (set the one for your provider; never hard-code it):
  ANTHROPIC_API_KEY    Claude API key.
  GEMINI_API_KEY       Gemini API key — free at https://aistudio.google.com/apikey
`;

function readStdin(): string {
  try {
    return readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));

  if (args.help || !args.file) {
    process.stdout.write(USAGE);
    return args.help ? 0 : 1;
  }

  let raw: string;
  try {
    raw = args.file === "-" ? readStdin() : readFileSync(args.file, "utf8");
  } catch (err) {
    process.stderr.write(
      `Error reading ${args.file}: ${err instanceof Error ? err.message : String(err)}\n`,
    );
    return 1;
  }

  if (!raw.trim()) {
    process.stderr.write("Error: input is empty.\n");
    return 1;
  }

  let client;
  try {
    client = createClient({ provider: args.provider, model: args.model });
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    return 1;
  }

  try {
    const outcome = await triage(client, raw, {
      tokenBudget: args.budget,
      context: { file: args.file === "-" ? "stdin" : args.file },
    });

    if (args.json) {
      process.stdout.write(JSON.stringify(outcome.result, null, 2) + "\n");
    } else {
      process.stdout.write(formatTriage(outcome.result) + "\n");
      if (outcome.trimmed) {
        process.stderr.write("\n(note: input was trimmed to fit the token budget)\n");
      }
      if (outcome.repaired) {
        process.stderr.write("(note: model output was repaired on one retry)\n");
      }
    }
    return 0;
  } catch (err) {
    process.stderr.write(
      `Triage failed: ${err instanceof Error ? err.message : String(err)}\n`,
    );
    return 2;
  }
}

main().then((code) => process.exit(code));
