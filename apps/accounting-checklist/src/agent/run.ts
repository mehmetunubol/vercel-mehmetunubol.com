import { query, type SDKMessage, type SDKResultMessage } from "@anthropic-ai/claude-agent-sdk";
import { approveInTerminal, type Approve } from "@/control/approval";
import { auditHooks, fileAuditLog, type AuditLog } from "@/control/audit-log";
import { permissionOptions } from "@/control/permissions";
import type { AccountingBackend } from "@/tools/backend";
import { createAccountingServer } from "@/tools/server";
import { agentEnv } from "./env";
import { MODEL, SYSTEM_PROMPT } from "./prompts";

export type RunOptions = {
  prompt: string;
  backend: AccountingBackend;
  approve?: Approve;
  log?: AuditLog;
  onMessage?: (message: SDKMessage) => void;
};

// Runs one request to completion. Throws if the SDK does (bad key, a limit
// reached); check `is_error` on the result for the rest.
export async function runAgent({
  prompt,
  backend,
  approve = approveInTerminal,
  log = fileAuditLog(),
  onMessage,
}: RunOptions): Promise<SDKResultMessage> {
  let result: SDKResultMessage | undefined;
  for await (const message of query({
    prompt,
    options: {
      model: MODEL,
      systemPrompt: SYSTEM_PROMPT,
      env: agentEnv(),
      persistSession: false,
      maxTurns: 15,
      maxBudgetUsd: 1,
      hooks: auditHooks(log),
      ...permissionOptions(createAccountingServer(backend), approve, log),
    },
  })) {
    onMessage?.(message);
    if (message.type === "result") result = message;
  }
  if (!result) throw new Error("The agent ended without a result");
  return result;
}
