import { createInterface } from "node:readline/promises";

export type Approve = (toolName: string, input: Record<string, unknown>, signal: AbortSignal) => Promise<boolean>;

// Shows the full input and asks in the terminal. Only "y" or "yes" approves;
// without a terminal to ask in, the answer is no.
export const approveInTerminal: Approve = async (toolName, input, signal) => {
  if (!process.stdin.isTTY) return false;
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log(`\n${toolName} wants to run with:\n${JSON.stringify(input, null, 2)}`);
    return /^y(es)?$/i.test((await terminal.question("Allow? [y/N] ", { signal })).trim());
  } finally {
    terminal.close();
  }
};
