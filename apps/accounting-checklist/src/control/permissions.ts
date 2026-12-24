import type { CanUseTool, McpSdkServerConfigWithInstance, Options } from "@anthropic-ai/claude-agent-sdk";
import type { Approve } from "./approval";
import type { AuditLog } from "./audit-log";

const SERVER = "accounting";
const AUTO_APPROVED = ["read_checklist", "search_emails", "read_email", "read_attachment", "read_ledger"];
const ASK_FIRST = ["add_ledger_rows", "create_gmail_draft"];

const fullName = (tool: string) => `mcp__${SERVER}__${tool}`;

// Every option that decides what the agent may do. A tool in neither list
// is denied, so a newly added one has to be placed deliberately.
export function permissionOptions(server: McpSdkServerConfigWithInstance, approve: Approve, log: AuditLog): Options {
  const canUseTool: CanUseTool = async (toolName, input, { signal }) => {
    const approved = ASK_FIRST.map(fullName).includes(toolName) && (await approve(toolName, input, signal));
    log({ event: approved ? "approved" : "declined", tool: toolName });
    return approved ? { behavior: "allow" } : { behavior: "deny", message: "The user declined this action." };
  };

  return {
    permissionMode: "default",
    tools: [], // no built-in tools (Bash, Read, ...)
    settingSources: [], // ignore allow rules and hooks from settings files
    strictMcpConfig: true, // only the server below
    mcpServers: {
      [SERVER]: {
        ...server,
        // Makes these reach canUseTool even if one is added to allowedTools
        // by mistake; allowedTools alone would skip the callback.
        tools: ASK_FIRST.map((name) => ({ name, permission_policy: "always_ask" as const })),
      },
    },
    allowedTools: AUTO_APPROVED.map(fullName),
    canUseTool,
  };
}
