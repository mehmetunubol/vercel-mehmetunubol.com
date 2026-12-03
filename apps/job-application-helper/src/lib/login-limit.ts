import { and, eq, gte, lt, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { loginAttempts } from "@/lib/db/schema";
import { tolerateMissingTable } from "@/lib/db/tolerant";

const TABLE = "login_attempts";

// Failed sign-ins allowed within the window before further attempts are
// refused: per username (password guessing on one account) and per IP
// (spraying many usernames).
export const LOGIN_WINDOW_MINUTES = 15;
export const MAX_FAILURES_PER_USERNAME = 5;
export const MAX_FAILURES_PER_IP = 20;

/** Usernames are matched case-insensitively for limiting. */
function normalize(username: string): string {
  return username.trim().toLowerCase().slice(0, 64);
}

/** First address in x-forwarded-for (set by Vercel), else x-real-ip. */
export function clientIp(headers: Headers): string | null {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return (forwarded || headers.get("x-real-ip")?.trim() || null)?.slice(0, 64) ?? null;
}

/** True when this username or IP has too many recent failures. */
export async function isLoginBlocked(
  username: string,
  ip: string | null,
  now = Date.now(),
): Promise<boolean> {
  const since = new Date(now - LOGIN_WINDOW_MINUTES * 60_000);
  return tolerateMissingTable(
    TABLE,
    async () => {
      const [counts] = await db
        .select({
          byUsername: sql<number>`count(*) filter (where ${loginAttempts.username} = ${normalize(username)})::int`,
          byIp: ip
            ? sql<number>`count(*) filter (where ${loginAttempts.ip} = ${ip})::int`
            : sql<number>`0`,
        })
        .from(loginAttempts)
        .where(
          and(
            gte(loginAttempts.createdAt, since),
            ip
              ? or(eq(loginAttempts.username, normalize(username)), eq(loginAttempts.ip, ip))
              : eq(loginAttempts.username, normalize(username)),
          ),
        );
      return (
        (counts?.byUsername ?? 0) >= MAX_FAILURES_PER_USERNAME ||
        (counts?.byIp ?? 0) >= MAX_FAILURES_PER_IP
      );
    },
    false,
  );
}

export async function recordFailedLogin(username: string, ip: string | null): Promise<void> {
  await tolerateMissingTable(
    TABLE,
    async () => {
      await db.insert(loginAttempts).values({ username: normalize(username), ip });
    },
    undefined,
  );
}

/** A successful sign-in clears that username's failures. */
export async function clearFailedLogins(username: string): Promise<void> {
  await tolerateMissingTable(
    TABLE,
    async () => {
      await db.delete(loginAttempts).where(eq(loginAttempts.username, normalize(username)));
    },
    undefined,
  );
}

/** Deletes attempts older than a day (run by the cleanup cron). */
export async function pruneLoginAttempts(now = Date.now()): Promise<number> {
  return tolerateMissingTable(
    TABLE,
    async () => {
      const deleted = await db
        .delete(loginAttempts)
        .where(lt(loginAttempts.createdAt, new Date(now - 86_400_000)))
        .returning({ id: loginAttempts.id });
      return deleted.length;
    },
    0,
  );
}
