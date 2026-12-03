/**
 * Tables added by a migration that hasn't been applied yet (migrations are
 * run manually) must not break the app: reads fall back to an empty result
 * and writes are skipped, with one console warning per table.
 */

/** True for Postgres "relation does not exist" (42P01), including when wrapped in drizzle's DrizzleQueryError. */
export function isMissingTableError(error: unknown): boolean {
  for (let current: unknown = error; current; current = (current as { cause?: unknown }).cause) {
    if ((current as { code?: unknown }).code === "42P01") return true;
  }
  return false;
}

const warned = new Set<string>();

export async function tolerateMissingTable<T>(
  table: string,
  run: () => Promise<T>,
  fallback: T,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (!isMissingTableError(error)) throw error;
    if (!warned.has(table)) {
      warned.add(table);
      console.warn(`${table} table is missing — run \`pnpm db:migrate\`. Falling back until then.`);
    }
    return fallback;
  }
}
