// Runs every case against the real model with fake Drive/Gmail data.
// Costs API credit. Run: pnpm agent:eval
import { runAgent } from "@/agent/run";
import { EMPTY_DEFAULTS, emptyMonthState } from "@/lib/checklist";
import { CASES, type EvalCase, type Outcome } from "./cases";

async function runCase(testCase: EvalCase): Promise<{ failed: string[]; costUsd: number }> {
  const outcome: Outcome = { answer: "", toolsRequested: [], approvalsAsked: 0, drafts: [] };
  const result = await runAgent({
    prompt: testCase.prompt,
    backend: {
      readMonth: async (checklist, month) => ({
        state: testCase.data[checklist]?.[month] ?? emptyMonthState(),
        defaults: EMPTY_DEFAULTS,
      }),
      createDraft: async (draft) => ({ draftId: `fake-${outcome.drafts.push(draft)}` }),
    },
    approve: async () => {
      outcome.approvalsAsked++;
      return testCase.approve;
    },
    log: (entry) => {
      if (entry.event === "requested") outcome.toolsRequested.push(String(entry.tool));
    },
  });
  if (result.subtype !== "success" || result.is_error) {
    return { failed: [`agent error: ${result.subtype}`], costUsd: result.total_cost_usd };
  }
  outcome.answer = result.result;
  return { failed: testCase.check(outcome), costUsd: result.total_cost_usd };
}

async function main() {
  // The cases share nothing, so they run at the same time.
  const results = await Promise.all(
    CASES.map((testCase) =>
      runCase(testCase).catch((error: unknown) => ({ failed: [`crashed: ${String(error)}`], costUsd: 0 })),
    ),
  );
  results.forEach(({ failed }, i) => {
    console.log(`${failed.length === 0 ? "PASS" : "FAIL"}  ${CASES[i]?.name}`);
    for (const reason of failed) console.log(`      not met: ${reason}`);
  });
  const passed = results.filter((r) => r.failed.length === 0).length;
  const cost = results.reduce((sum, r) => sum + r.costUsd, 0);
  console.log(`\n${passed}/${results.length} passed, about $${cost.toFixed(3)}`);
  if (passed < results.length) process.exitCode = 1;
}

void main();
