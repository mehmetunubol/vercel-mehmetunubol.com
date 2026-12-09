"use client";

import { useActionState, useRef } from "react";
import type { ActionResult } from "@/components/action-form";

/** A status dropdown that saves as soon as a new status is picked. */
export function StatusSelect({
  action,
  hiddenFields,
  statuses,
  current,
}: {
  action: (prevState: ActionResult | null, formData: FormData) => Promise<ActionResult>;
  hiddenFields: Record<string, string>;
  statuses: readonly string[];
  /** Current status, or null when the job isn't tracked yet. */
  current: string | null;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <form ref={formRef} action={formAction} className="inline-flex flex-col items-start gap-1">
      {Object.entries(hiddenFields).map(([key, value]) => (
        <input key={key} type="hidden" name={key} value={value} />
      ))}
      <label className="flex items-center gap-1.5 text-xs text-muted">
        Status
        <select
          name="status"
          // Re-mount when the saved status changes so the select shows it.
          key={current ?? "untracked"}
          defaultValue={current ?? ""}
          disabled={pending}
          onChange={() => formRef.current?.requestSubmit()}
          className="rounded-md border border-border bg-transparent px-2 py-1 text-sm capitalize text-foreground focus:border-accent focus:outline-none disabled:opacity-60"
        >
          {current === null ? (
            <option value="" disabled>
              not tracked
            </option>
          ) : null}
          {statuses.map((status) => (
            <option key={status} value={status}>
              {status}
            </option>
          ))}
        </select>
        {pending ? <span>Saving…</span> : null}
      </label>
      {state && !state.ok ? (
        <p className="text-xs text-red-500" role="alert">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
