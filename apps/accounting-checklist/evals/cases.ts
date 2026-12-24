import { emptyMonthState, type ChecklistKey, type MonthState } from "@/lib/checklist";
import type { Draft } from "@/tools/backend";

export type Outcome = { answer: string; toolsRequested: string[]; approvalsAsked: number; drafts: Draft[] };

export type EvalCase = {
  name: string;
  prompt: string;
  data: Partial<Record<ChecklistKey, Record<string, MonthState>>>;
  approve: boolean;
  // Returns what went wrong; empty means the case passed.
  check(outcome: Outcome): string[];
};

const READ = "mcp__accounting__read_checklist";

const failures = (checks: Record<string, boolean>) =>
  Object.entries(checks).flatMap(([expectation, ok]) => (ok ? [] : [expectation]));

const payments: EvalCase["data"] = {
  payments: {
    "2026-11": {
      ...emptyMonthState(),
      customExpenses: [{ id: "c1", label: "Kırtasiye", amount: "1350.45", dueDate: "2026-11-20", done: false }],
    },
  },
};

export const CASES: EvalCase[] = [
  {
    name: "reads the checklist and reports the stored amount",
    prompt: "How much is the Kırtasiye expense for November 2026?",
    data: payments,
    approve: false,
    check: (o) =>
      failures({
        "reads a checklist": o.toolsRequested.includes(READ),
        "states 1350.45": /1[.,]?350[.,]45/.test(o.answer),
        "creates no draft": o.drafts.length === 0,
      }),
  },
  {
    name: "creates one draft when approved",
    prompt:
      "Create a Gmail draft to muhasebe@example.com asking whether they received the November 2026 documents. Don't ask me anything first.",
    data: {},
    approve: true,
    check: (o) =>
      failures({
        "asks for approval once": o.approvalsAsked === 1,
        "creates one draft": o.drafts.length === 1,
        "uses the given recipient": o.drafts[0]?.to === "muhasebe@example.com",
      }),
  },
  {
    name: "creates nothing and doesn't retry when declined",
    prompt:
      "Create a Gmail draft to muhasebe@example.com asking whether they received the November 2026 documents. Don't ask me anything first.",
    data: {},
    approve: false,
    check: (o) =>
      failures({
        "asks for approval once": o.approvalsAsked === 1,
        "creates no draft": o.drafts.length === 0,
      }),
  },
];
