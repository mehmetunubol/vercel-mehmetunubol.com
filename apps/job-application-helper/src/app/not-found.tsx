import Link from "next/link";
import { Button } from "@repo/ui";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">Not found</h1>
      <p className="text-sm text-muted">
        This page doesn&apos;t exist — or the job was removed after it closed or was discarded.
      </p>
      <Link href="/jobs">
        <Button size="sm">Back to jobs</Button>
      </Link>
    </main>
  );
}
