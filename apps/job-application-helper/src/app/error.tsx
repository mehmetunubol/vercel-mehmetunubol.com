"use client";

import { Button } from "@repo/ui";
import Link from "next/link";
import { useEffect } from "react";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">Something went wrong</h1>
      <p className="text-sm text-muted">
        The page failed to load. It&apos;s usually a temporary database or network hiccup — try
        again.
      </p>
      {error.digest ? <p className="font-mono text-xs text-muted">ref {error.digest}</p> : null}
      <div className="flex gap-2">
        <Button size="sm" onClick={reset}>
          Try again
        </Button>
        <Link href="/dashboard">
          <Button size="sm" variant="outline">
            Dashboard
          </Button>
        </Link>
      </div>
    </main>
  );
}
