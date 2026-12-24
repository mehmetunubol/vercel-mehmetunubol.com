// Runs one request against the real mailbox, Drive and ledger.
// Run: pnpm agent:run "Record the invoices I received in November 2026"
//      pnpm agent:login
import { googleBackend } from "@/tools/backend";
import { googleAccessToken, login } from "./google-login";
import { runAgent } from "./run";

async function main() {
  const [command, ...words] = process.argv.slice(2);
  if (command === "login") return login();

  const prompt = words.join(" ").trim();
  if (command !== "run" || !prompt) throw new Error('Usage: pnpm agent:run "<request>"');

  const result = await runAgent({
    prompt,
    backend: googleBackend(googleAccessToken()),
    onMessage(message) {
      if (message.type !== "assistant") return;
      for (const block of message.message.content) {
        if (block.type === "text") console.log(`\n${block.text}`);
        else if (block.type === "tool_use") console.log(`  → ${block.name.split("__").at(-1)}`);
      }
    },
  });
  console.log(`\n(${result.num_turns} turns, about $${result.total_cost_usd.toFixed(2)})`);
  if (result.is_error) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
