import { Badge, Card, CardContent, CardHeader, CardTitle } from "@repo/ui";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { requireUserId } from "@/lib/auth";
import { db } from "@/lib/db";
import { searchPreferences } from "@/lib/db/schema";
import { AppShell } from "@/components/app-shell";
import { ActionForm, type ActionResult } from "@/components/action-form";

const inputClass =
  "w-full rounded-md border border-border bg-transparent px-2.5 py-1.5 text-sm transition-colors focus:border-accent focus:outline-none";

function parseList(value: FormDataEntryValue | null): string[] {
  if (typeof value !== "string") return [];
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

async function savePreferences(
  _prevState: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  "use server";
  const userId = await requireUserId();
  if (!userId) return { ok: false, message: "Not signed in." };

  const keywords = parseList(formData.get("keywords"));
  const excludeKeywords = parseList(formData.get("excludeKeywords"));
  const locations = parseList(formData.get("locations"));
  const remoteOnly = formData.get("remoteOnly") === "on";
  const remoteRegions = parseList(formData.get("remoteRegions"));

  await db
    .insert(searchPreferences)
    .values({ userId, keywords, excludeKeywords, locations, remoteOnly, remoteRegions })
    .onConflictDoUpdate({
      target: searchPreferences.userId,
      set: {
        keywords,
        excludeKeywords,
        locations,
        remoteOnly,
        remoteRegions,
        updatedAt: new Date(),
      },
    });

  revalidatePath("/preferences");
  revalidatePath("/jobs");
  return { ok: true };
}

export default async function PreferencesPage() {
  const userId = await requireUserId();
  const [prefs] = userId
    ? await db.select().from(searchPreferences).where(eq(searchPreferences.userId, userId)).limit(1)
    : [];

  return (
    <AppShell>
      <div className="max-w-2xl space-y-6">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Search preferences</h1>
          <p className="text-sm text-muted">
            Filters which jobs you see on the Jobs page. It doesn&apos;t change what gets fetched —
            syncs still pull everything, and &ldquo;Clear all non-matching jobs&rdquo; removes the
            rest.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Your list</CardTitle>
          </CardHeader>
          <CardContent>
            <ActionForm
              action={savePreferences}
              submitLabel="Save preferences"
              pendingText="Saving…"
              successText="Saved."
              size="sm"
              className="space-y-4"
            >
              <label className="block space-y-1.5">
                <span className="text-sm font-medium">Keywords</span>
                <span className="block text-xs text-muted">
                  Comma-separated, must match at least one.
                </span>
                <input
                  name="keywords"
                  defaultValue={prefs?.keywords.join(", ") ?? ""}
                  placeholder="e.g. staff engineer, platform, backend"
                  className={inputClass}
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-sm font-medium">Exclude keywords</span>
                <span className="block text-xs text-muted">Comma-separated, drops any match.</span>
                <input
                  name="excludeKeywords"
                  defaultValue={prefs?.excludeKeywords.join(", ") ?? ""}
                  placeholder="e.g. unpaid, internship"
                  className={inputClass}
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-sm font-medium">Locations</span>
                <span className="block text-xs text-muted">
                  Comma-separated, must match at least one. Leave empty for any location.
                </span>
                <input
                  name="locations"
                  defaultValue={prefs?.locations.join(", ") ?? ""}
                  placeholder="e.g. Berlin, Istanbul"
                  className={inputClass}
                />
              </label>

              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="remoteOnly"
                  defaultChecked={prefs?.remoteOnly ?? false}
                  className="h-4 w-4 rounded border-border accent-accent"
                />
                Remote jobs
                <span className="text-xs text-muted">
                  (no locations above: remote only · with locations: those places plus remote
                  anywhere)
                </span>
              </label>

              <label className="block space-y-1.5">
                <span className="text-sm font-medium">Remote regions</span>
                <span className="block text-xs text-muted">
                  Comma-separated. Remote jobs restricted to a region must name one of these in
                  their location (e.g. &ldquo;Remote (USA)&rdquo; is hidden unless you list USA).
                  Remote jobs with no stated region always show. Leave empty to allow every remote
                  job. Matches the location text, so list countries too (e.g. Germany).
                </span>
                <input
                  name="remoteRegions"
                  defaultValue={prefs?.remoteRegions.join(", ") ?? ""}
                  placeholder="e.g. worldwide, anywhere, europe, emea, turkey"
                  className={inputClass}
                />
              </label>
            </ActionForm>
          </CardContent>
        </Card>

        {prefs &&
        (prefs.keywords.length > 0 ||
          prefs.excludeKeywords.length > 0 ||
          prefs.locations.length > 0) ? (
          <div className="flex flex-wrap gap-2">
            {prefs.keywords.map((keyword) => (
              <Badge key={`k-${keyword}`} variant="accent">
                {keyword}
              </Badge>
            ))}
            {prefs.excludeKeywords.map((keyword) => (
              <Badge key={`x-${keyword}`} variant="outline" className="text-red-500">
                −{keyword}
              </Badge>
            ))}
            {prefs.locations.map((location) => (
              <Badge key={`l-${location}`} variant="default">
                {location}
              </Badge>
            ))}
            {prefs.remoteOnly ? <Badge variant="default">remote</Badge> : null}
            {prefs.remoteOnly
              ? prefs.remoteRegions.map((region) => (
                  <Badge key={`r-${region}`} variant="outline">
                    remote: {region}
                  </Badge>
                ))
              : null}
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
