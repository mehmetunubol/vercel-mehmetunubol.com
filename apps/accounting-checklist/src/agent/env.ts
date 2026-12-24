import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const ENV_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.env");

// Shell credentials and Claude Code settings that could make the SDK bill or
// call something other than the key in .env.
const AMBIENT_CLAUDE_VARS = /^(ANTHROPIC_|CLAUDE)/;

// The environment for the SDK's subprocess. `options.env` replaces the
// inherited environment, so PATH, proxy settings etc. are passed through.
export function agentEnv(
  envFile = ENV_FILE,
  inherited: Record<string, string | undefined> = process.env,
): Record<string, string | undefined> {
  let apiKey: string | undefined;
  try {
    apiKey = parseEnv(readFileSync(envFile, "utf8")).ANTHROPIC_API_KEY?.trim();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  if (!apiKey) throw new Error(`ANTHROPIC_API_KEY is not set in ${envFile}. Copy .env.example to .env and fill it in.`);

  const passedThrough = Object.entries(inherited).filter(([name]) => !AMBIENT_CLAUDE_VARS.test(name));
  return { ...Object.fromEntries(passedThrough), ANTHROPIC_API_KEY: apiKey };
}
