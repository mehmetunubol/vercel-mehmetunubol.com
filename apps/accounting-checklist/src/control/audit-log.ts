import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import type { HookCallback, Options } from "@anthropic-ai/claude-agent-sdk";

export type AuditLog = (entry: Record<string, unknown>) => void;

// One JSON object per line. The default location is gitignored, because tool
// inputs include amounts and email text.
export function fileAuditLog(file = path.resolve(".agent-logs", "audit.jsonl")): AuditLog {
  mkdirSync(path.dirname(file), { recursive: true });
  return (entry) => appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
}

// Records every tool call and how it ended. Hooks run for auto-approved
// calls too, which canUseTool never sees.
export function auditHooks(log: AuditLog): Options["hooks"] {
  const record: HookCallback = async (input) => {
    if (input.hook_event_name === "PreToolUse") {
      log({ event: "requested", tool: input.tool_name, input: input.tool_input });
    } else if (input.hook_event_name === "PostToolUse") {
      log({ event: "succeeded", tool: input.tool_name });
    } else if (input.hook_event_name === "PostToolUseFailure") {
      log({ event: "failed", tool: input.tool_name, error: input.error });
    }
    return {};
  };
  return {
    // A call that can't be logged doesn't run.
    PreToolUse: [{ hooks: [record], onFailure: "block" }],
    PostToolUse: [{ hooks: [record] }],
    PostToolUseFailure: [{ hooks: [record] }],
  };
}
