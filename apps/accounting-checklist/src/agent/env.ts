import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

export const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ENV_FILE = path.join(APP_ROOT, ".env");

// Shell credentials and Claude Code settings that could make the SDK bill or
// call something other than the key in .env.
const AMBIENT_CLAUDE_VARS = /^(ANTHROPIC_|CLAUDE)/;

// Reads settings from the .env file itself, never from the shell.
export function requireFromEnvFile<Name extends string>(...names: Name[]): Record<Name, string> {
  let file: Record<string, string | undefined> = {};
  try {
    file = parseEnv(readFileSync(ENV_FILE, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const missing = names.filter((name) => !file[name]?.trim());
  if (missing.length > 0) {
    throw new Error(`Not set in ${ENV_FILE}: ${missing.join(", ")}. Copy .env.example to .env and fill it in.`);
  }
  return Object.fromEntries(names.map((name) => [name, file[name]!.trim()])) as Record<Name, string>;
}

// The environment for the SDK's subprocess. `options.env` replaces the
// inherited environment, so PATH, proxy settings etc. are passed through.
export function agentEnv(): Record<string, string | undefined> {
  const passedThrough = Object.entries(process.env).filter(([name]) => !AMBIENT_CLAUDE_VARS.test(name));
  return { ...Object.fromEntries(passedThrough), ...requireFromEnvFile("ANTHROPIC_API_KEY") };
}
