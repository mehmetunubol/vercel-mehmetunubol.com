import { Badge, Card, CardContent, CardHeader, CardTitle } from "@repo/ui";
import { and, desc, eq, inArray } from "drizzle-orm";
import { notFound } from "next/navigation";
import { revalidatePath } from "next/cache";
import { extractApplyContacts, mailtoHref, mailtoIncludesBody } from "@/lib/apply-contacts";
import { requireUserId } from "@/lib/auth";
import { generateCoverLetter } from "@/lib/cover-letter";
import { db } from "@/lib/db";
import { applicationStatusEnum, applications, jobs, matches, profiles } from "@/lib/db/schema";
import { isGeminiQuotaExhaustedForToday } from "@/lib/gemini";
import { matchJobToProfile, matchRationaleSchema } from "@/lib/matching";
import { profileDataSchema } from "@/lib/profile-schema";
import { getStatusHistory, recordStatusEvents } from "@/lib/status-history";
import { formatDate } from "@/lib/format";
import { discardJobAction } from "../actions";
import { AppShell } from "@/components/app-shell";
import { ActionForm, type ActionResult } from "@/components/action-form";
import { CopyButton } from "@/components/copy-button";
import { StatusSelect } from "@/components/status-select";

async function geminiFailureMessage(): Promise<string> {
  return (await isGeminiQuotaExhaustedForToday())
    ? "Gemini's free-tier daily quota is used up on every configured model — it resets at midnight Pacific time."
    : "Gemini didn't return a result (transient error) — try again in a bit.";
}

async function runMatch(
  _prevState: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  "use server";
  const userId = await requireUserId();
  if (!userId) return { ok: false, message: "Not signed in." };

  const jobId = formData.get("jobId");
  const profileId = formData.get("profileId");
  if (typeof jobId !== "string" || typeof profileId !== "string") {
    return { ok: false, message: "Missing job or profile." };
  }

  const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId)).limit(1);
  const [profile] = await db
    .select()
    .from(profiles)
    .where(and(eq(profiles.id, profileId), eq(profiles.userId, userId)))
    .limit(1);
  if (!job || !profile) return { ok: false, message: "Job or profile no longer exists." };

  const profileData = profileDataSchema.parse(profile.data);
  const result = await matchJobToProfile(
    job.title,
    job.company,
    job.rawDescription,
    profileData,
    job.location,
  );
  if (!result) return { ok: false, message: await geminiFailureMessage() };

  const [match] = await db
    .insert(matches)
    .values({ jobId, profileId, score: result.score, rationale: result.rationale })
    .returning({ id: matches.id });

  // A tracked job that hadn't been scored yet moves to "matched".
  await db
    .update(applications)
    .set({ status: "matched", matchId: match!.id, updatedAt: new Date() })
    .where(
      and(
        eq(applications.jobId, jobId),
        eq(applications.userId, userId),
        eq(applications.status, "discovered"),
      ),
    )
    .returning({ id: applications.id })
    .then((rows) =>
      recordStatusEvents(
        rows.map((row) => row.id),
        "matched",
      ),
    );
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/applications");
  return { ok: true };
}

async function draftCoverLetter(
  _prevState: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  "use server";
  const userId = await requireUserId();
  if (!userId) return { ok: false, message: "Not signed in." };

  const jobId = formData.get("jobId");
  const profileId = formData.get("profileId");
  if (typeof jobId !== "string" || typeof profileId !== "string") {
    return { ok: false, message: "Missing job or profile." };
  }

  const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId)).limit(1);
  const [profile] = await db
    .select()
    .from(profiles)
    .where(and(eq(profiles.id, profileId), eq(profiles.userId, userId)))
    .limit(1);
  if (!job || !profile) return { ok: false, message: "Job or profile no longer exists." };

  const profileData = profileDataSchema.parse(profile.data);
  const coverLetter = await generateCoverLetter(
    job.title,
    job.company,
    job.rawDescription,
    profileData,
  );
  if (!coverLetter) return { ok: false, message: await geminiFailureMessage() };

  const [existing] = await db
    .select()
    .from(applications)
    .where(and(eq(applications.jobId, jobId), eq(applications.userId, userId)))
    .limit(1);

  if (existing) {
    // Early stages move forward to "drafted"; later ones (applied,
    // interviewing, …) keep their status and just get the new letter.
    const advance = existing.status === "discovered" || existing.status === "matched";
    await db
      .update(applications)
      .set({
        coverLetter,
        updatedAt: new Date(),
        ...(advance ? { status: "drafted" as const } : {}),
      })
      .where(eq(applications.id, existing.id));
    if (advance) await recordStatusEvents([existing.id], "drafted");
  } else {
    const [created] = await db
      .insert(applications)
      .values({ userId, jobId, profileId, coverLetter, status: "drafted" })
      .returning({ id: applications.id });
    await recordStatusEvents([created!.id], "drafted");
  }
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/applications");
  return { ok: true };
}

async function trackApplication(
  _prevState: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  "use server";
  const userId = await requireUserId();
  if (!userId) return { ok: false, message: "Not signed in." };

  const jobId = formData.get("jobId");
  const profileId = formData.get("profileId");
  if (typeof jobId !== "string" || typeof profileId !== "string") {
    return { ok: false, message: "Missing job or profile." };
  }

  const [profile] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(profiles.id, profileId), eq(profiles.userId, userId)))
    .limit(1);
  if (!profile) return { ok: false, message: "Profile not found." };

  const [existing] = await db
    .select()
    .from(applications)
    .where(and(eq(applications.jobId, jobId), eq(applications.userId, userId)))
    .limit(1);
  if (existing) return { ok: true };

  const [latestMatch] = await db
    .select()
    .from(matches)
    .where(and(eq(matches.jobId, jobId), eq(matches.profileId, profileId)))
    .orderBy(desc(matches.createdAt))
    .limit(1);

  const status = latestMatch ? "matched" : "discovered";
  const [created] = await db
    .insert(applications)
    .values({ userId, jobId, profileId, matchId: latestMatch?.id, status })
    .returning({ id: applications.id });
  await recordStatusEvents([created!.id], status);
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/applications");
  return { ok: true };
}

const textareaClass =
  "w-full rounded-md border border-border bg-transparent px-2.5 py-1.5 text-sm transition-colors focus:border-accent focus:outline-none";

async function saveApplicationDetails(
  _prevState: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  "use server";
  const userId = await requireUserId();
  if (!userId) return { ok: false, message: "Not signed in." };

  const applicationId = formData.get("applicationId");
  const jobId = formData.get("jobId");
  const status = formData.get("status");
  const coverLetter = String(formData.get("coverLetter") ?? "").trim();
  const notes = String(formData.get("notes") ?? "").trim();
  if (typeof applicationId !== "string" || typeof jobId !== "string") {
    return { ok: false, message: "Missing application." };
  }
  const statuses = applicationStatusEnum.enumValues as readonly string[];
  if (typeof status !== "string" || !statuses.includes(status)) {
    return { ok: false, message: "Unknown status." };
  }

  const [before] = await db
    .select({ status: applications.status })
    .from(applications)
    .where(and(eq(applications.id, applicationId), eq(applications.userId, userId)))
    .limit(1);
  if (!before) return { ok: false, message: "Application not found." };

  const nextStatus = status as (typeof applicationStatusEnum.enumValues)[number];
  const updated = await db
    .update(applications)
    .set({
      status: nextStatus,
      coverLetter: coverLetter || null,
      notes: notes || null,
      updatedAt: new Date(),
    })
    .where(and(eq(applications.id, applicationId), eq(applications.userId, userId)))
    .returning({ id: applications.id });
  if (updated.length === 0) return { ok: false, message: "Application not found." };
  if (before.status !== nextStatus) await recordStatusEvents([applicationId], nextStatus);

  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/applications");
  return { ok: true };
}

/**
 * Sets the job's application status, creating the application (against your
 * latest profile) when the job isn't tracked yet. Records the change in the
 * status history.
 */
async function setApplicationStatus(
  _prevState: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  "use server";
  const userId = await requireUserId();
  if (!userId) return { ok: false, message: "Not signed in." };
  const jobId = formData.get("jobId");
  const status = formData.get("status");
  if (typeof jobId !== "string") return { ok: false, message: "Missing job." };
  const statuses = applicationStatusEnum.enumValues as readonly string[];
  if (typeof status !== "string" || !statuses.includes(status)) {
    return { ok: false, message: "Unknown status." };
  }
  const nextStatus = status as (typeof applicationStatusEnum.enumValues)[number];

  const [existing] = await db
    .select({ id: applications.id, status: applications.status })
    .from(applications)
    .where(and(eq(applications.jobId, jobId), eq(applications.userId, userId)))
    .limit(1);

  if (existing) {
    if (existing.status !== nextStatus) {
      await db
        .update(applications)
        .set({ status: nextStatus, updatedAt: new Date() })
        .where(and(eq(applications.id, existing.id), eq(applications.userId, userId)));
      await recordStatusEvents([existing.id], nextStatus);
    }
  } else {
    const [profile] = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(eq(profiles.userId, userId))
      .orderBy(desc(profiles.createdAt))
      .limit(1);
    if (!profile) return { ok: false, message: "Add a profile (CV) first to track applications." };
    const [latestMatch] = await db
      .select({ id: matches.id })
      .from(matches)
      .where(and(eq(matches.jobId, jobId), eq(matches.profileId, profile.id)))
      .orderBy(desc(matches.createdAt))
      .limit(1);
    const [created] = await db
      .insert(applications)
      .values({
        userId,
        jobId,
        profileId: profile.id,
        matchId: latestMatch?.id,
        status: nextStatus,
      })
      .returning({ id: applications.id });
    if (created) await recordStatusEvents([created.id], nextStatus);
  }

  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/jobs");
  revalidatePath("/applications");
  revalidatePath("/dashboard");
  return { ok: true };
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function JobDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // A malformed id would make Postgres reject the uuid cast — treat it as missing.
  if (!UUID_PATTERN.test(id)) notFound();
  const userId = await requireUserId();
  // Independent reads run concurrently — each is a separate round trip on neon-http.
  const [[job], userProfiles, [application]] = await Promise.all([
    db.select().from(jobs).where(eq(jobs.id, id)).limit(1),
    userId
      ? db
          .select()
          .from(profiles)
          .where(eq(profiles.userId, userId))
          .orderBy(desc(profiles.createdAt))
      : Promise.resolve([]),
    userId
      ? db
          .select()
          .from(applications)
          .where(and(eq(applications.jobId, id), eq(applications.userId, userId)))
          .limit(1)
      : Promise.resolve([]),
  ]);
  if (!job) notFound();
  const latestProfile = userProfiles[0];

  const profileIds = userProfiles.map((profile) => profile.id);
  const [[latestMatch], history] = await Promise.all([
    profileIds.length > 0
      ? db
          .select()
          .from(matches)
          .where(and(eq(matches.jobId, id), inArray(matches.profileId, profileIds)))
          .orderBy(desc(matches.createdAt))
          .limit(1)
      : Promise.resolve([]),
    application ? getStatusHistory(application.id) : Promise.resolve([]),
  ]);
  const parsedRationale = latestMatch
    ? matchRationaleSchema.safeParse(latestMatch.rationale)
    : null;
  const rationale = parsedRationale?.success ? parsedRationale.data : null;

  // Postings without an apply button (Hacker News) say how to apply in the text.
  const contacts = extractApplyContacts(job.rawDescription);
  const showApplyCard =
    contacts.emails.length > 0 || (job.source === "hackernews" && contacts.links.length > 0);
  const mailSubject = `Application: ${job.title}${job.company !== "Unknown" ? ` at ${job.company}` : ""}`;
  const coverLetterText = application?.coverLetter ?? null;
  // Not tracked yet, or tracked but not sent: "Mark as applied" is the next step.
  const canMarkApplied =
    !application || ["discovered", "matched", "drafted", "ready"].includes(application.status);

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{job.title}</h1>
            <Badge variant="outline">{job.source}</Badge>
          </div>
          <p className="text-sm text-muted">
            {job.company}
            {job.location ? ` — ${job.location}` : ""}
          </p>
          {job.url ? (
            <a
              href={job.url}
              target="_blank"
              rel="noreferrer"
              className="inline-block text-sm text-accent hover:underline"
            >
              View original posting →
            </a>
          ) : null}
        </div>

        {latestProfile ? (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-accent/5 p-3">
            {canMarkApplied ? (
              <ActionForm
                action={setApplicationStatus}
                hiddenFields={{ jobId: job.id, status: "applied" }}
                submitLabel="✓ Mark as applied"
                pendingText="Saving…"
                size="sm"
              />
            ) : (
              <Badge variant="accent" className="capitalize">
                {application?.status}
              </Badge>
            )}
            <StatusSelect
              action={setApplicationStatus}
              hiddenFields={{ jobId: job.id }}
              statuses={applicationStatusEnum.enumValues}
              current={application?.status ?? null}
            />
            {latestMatch ? (
              <Badge
                variant={latestMatch.score >= 70 ? "accent" : "default"}
                className="ml-auto tabular-nums"
                title="Your latest match score"
              >
                {latestMatch.score}/100
              </Badge>
            ) : null}
          </div>
        ) : null}

        {latestProfile ? (
          <div className="flex flex-wrap items-start gap-2">
            <ActionForm
              action={runMatch}
              hiddenFields={{ jobId: job.id, profileId: latestProfile.id }}
              submitLabel={latestMatch ? "Re-run match" : "Match against profile"}
              pendingText="Scoring…"
              size="sm"
            />
            <ActionForm
              action={draftCoverLetter}
              hiddenFields={{ jobId: job.id, profileId: latestProfile.id }}
              submitLabel="Draft cover letter"
              pendingText="Drafting…"
              size="sm"
              variant="outline"
            />
            {!application ? (
              <ActionForm
                action={trackApplication}
                hiddenFields={{ jobId: job.id, profileId: latestProfile.id }}
                submitLabel="Track in applications"
                pendingText="Adding…"
                size="sm"
                variant="outline"
              />
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-muted">
            No profile yet — visit Profile to fetch or upload one first.
          </p>
        )}

        {!application ? (
          <ActionForm
            action={discardJobAction}
            hiddenFields={{ jobId: job.id }}
            submitLabel="Discard this job"
            pendingText="Discarding…"
            size="sm"
            variant="ghost"
            className="inline-flex flex-col items-start gap-1.5 [&>button]:text-red-500"
          />
        ) : null}

        {latestMatch ? (
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <CardTitle className="text-base">Match score</CardTitle>
              <Badge
                variant={latestMatch.score >= 70 ? "accent" : "default"}
                className="tabular-nums"
              >
                {latestMatch.score}/100
              </Badge>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <p className="text-muted">{rationale?.summary}</p>
              {rationale?.aligned.length ? (
                <div className="space-y-1">
                  <h3 className="text-xs font-medium uppercase tracking-wide text-muted">
                    Strengths
                  </h3>
                  <ul className="list-disc space-y-0.5 pl-5">
                    {rationale.aligned.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {rationale?.gaps.length ? (
                <div className="space-y-1">
                  <h3 className="text-xs font-medium uppercase tracking-wide text-muted">Gaps</h3>
                  <ul className="list-disc space-y-0.5 pl-5">
                    {rationale.gaps.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        {showApplyCard ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">How to apply</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {contacts.emails.length > 0 ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2">
                    {contacts.emails.map((email) => (
                      <a
                        key={email}
                        href={mailtoHref(email, mailSubject, coverLetterText)}
                        className="rounded-md border border-border px-2.5 py-1 text-sm transition-colors hover:border-accent/40"
                      >
                        ✉ Email {email}
                      </a>
                    ))}
                  </div>
                  <p className="text-xs text-muted">
                    {!coverLetterText
                      ? "Opens your mail app with the subject filled in. Draft a cover letter first to have it filled in as the body too."
                      : mailtoIncludesBody(coverLetterText)
                        ? "Opens your mail app with the subject and your cover letter filled in."
                        : "Opens your mail app with the subject filled in — the cover letter is too long for a mail link, so copy it from below."}{" "}
                    Attach your CV and review before sending.
                  </p>
                </div>
              ) : null}
              {contacts.links.length > 0 ? (
                <ul className="space-y-1">
                  {contacts.links.map((link) => (
                    <li key={link} className="truncate">
                      <a
                        href={link}
                        target="_blank"
                        rel="noreferrer"
                        className="text-accent hover:underline"
                      >
                        {link}
                      </a>
                    </li>
                  ))}
                </ul>
              ) : null}
              {canMarkApplied && latestProfile ? (
                <ActionForm
                  action={setApplicationStatus}
                  hiddenFields={{ jobId: job.id, status: "applied" }}
                  submitLabel="I sent it — mark as applied"
                  pendingText="Saving…"
                  size="sm"
                  variant="outline"
                />
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        {application ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Your application</CardTitle>
            </CardHeader>
            <CardContent>
              <ActionForm
                action={saveApplicationDetails}
                hiddenFields={{ applicationId: application.id, jobId: job.id }}
                submitLabel="Save"
                pendingText="Saving…"
                successText="Saved."
                size="sm"
                className="space-y-4"
              >
                <label className="block space-y-1.5">
                  <span className="text-sm font-medium">Status</span>
                  <select
                    name="status"
                    defaultValue={application.status}
                    className={`${textareaClass} w-auto capitalize`}
                  >
                    {applicationStatusEnum.enumValues.map((status) => (
                      <option key={status} value={status}>
                        {status}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="cover-letter" className="text-sm font-medium">
                      Cover letter
                    </label>
                    <CopyButton targetId="cover-letter" />
                  </div>
                  <textarea
                    id="cover-letter"
                    name="coverLetter"
                    defaultValue={application.coverLetter ?? ""}
                    placeholder="Draft one with the button above, or write your own."
                    rows={application.coverLetter ? 14 : 4}
                    className={textareaClass}
                  />
                </div>
                <label className="block space-y-1.5">
                  <span className="text-sm font-medium">Notes</span>
                  <textarea
                    name="notes"
                    defaultValue={application.notes ?? ""}
                    placeholder="Contacts, dates, interview prep…"
                    rows={4}
                    className={textareaClass}
                  />
                </label>
              </ActionForm>
              {history.length > 0 ? (
                <div className="mt-6 space-y-2 border-t border-border pt-4">
                  <h3 className="text-xs font-medium tracking-wide text-muted uppercase">
                    History
                  </h3>
                  <ol className="space-y-1 text-sm">
                    {history.map((event, index) => (
                      <li
                        key={`${event.status}-${index}`}
                        className="flex items-center justify-between gap-3"
                      >
                        <span className="capitalize">{event.status}</span>
                        <time
                          dateTime={event.at.toISOString()}
                          className="text-xs text-muted tabular-nums"
                        >
                          {formatDate(event.at)}
                        </time>
                      </li>
                    ))}
                  </ol>
                </div>
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardContent className="whitespace-pre-wrap p-6 text-sm text-muted">
            {job.rawDescription}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
