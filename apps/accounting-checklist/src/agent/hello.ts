// The smallest possible agent loop: one tool, every message printed.
// Run: pnpm agent:hello
import { createSdkMcpServer, query, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { agentEnv } from "./env";
import { MODEL } from "./prompts";

const addKurus = tool(
  "add_kurus",
  "Add two amounts given in kuruş (1 TL = 100 kuruş) and return the total in kuruş.",
  { a: z.number().int(), b: z.number().int() },
  async ({ a, b }) => ({ content: [{ type: "text", text: String(a + b) }] }),
  { annotations: { readOnlyHint: true, openWorldHint: false } },
);

async function main() {
  const messages = query({
    prompt: "Use the add_kurus tool to add 135045 and 9955 kuruş, then tell me the total in TL.",
    options: {
      model: MODEL,
      env: agentEnv(),
      // The key in mcpServers ("hello") is the middle part of the tool's full name.
      mcpServers: { hello: createSdkMcpServer({ name: "hello", tools: [addKurus], alwaysLoad: true }) },
      allowedTools: ["mcp__hello__add_kurus"],
      tools: [], // no built-in tools (Bash, Read, ...)
      settingSources: [], // ignore ~/.claude and .claude settings
      strictMcpConfig: true, // ignore MCP servers configured elsewhere
      persistSession: false,
      maxTurns: 5,
      maxBudgetUsd: 0.25,
    },
  });

  let n = 0;
  for await (const message of messages) {
    const subtype = "subtype" in message ? `/${message.subtype}` : "";
    console.log(`\n--- #${++n} ${message.type}${subtype} ---`);
    console.log(JSON.stringify(message, null, 2));
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
