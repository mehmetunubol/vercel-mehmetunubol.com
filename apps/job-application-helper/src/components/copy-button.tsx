"use client";

import { useState } from "react";

/** Copies `targetId`'s current value (a textarea/input) or `text` to the clipboard. */
export function CopyButton({
  targetId,
  text,
  label = "Copy",
}: {
  targetId?: string;
  text?: string;
  label?: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  async function copy() {
    const element = targetId ? document.getElementById(targetId) : null;
    const value =
      element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement
        ? element.value
        : (text ?? "");
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 2000);
  }

  return (
    <button
      type="button"
      onClick={copy}
      className="rounded-md px-2 py-1 text-xs text-muted transition-colors hover:bg-neutral-100 hover:text-foreground dark:hover:bg-neutral-800"
    >
      <span aria-live="polite">
        {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : label}
      </span>
    </button>
  );
}
