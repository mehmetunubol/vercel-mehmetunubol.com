import { Badge, Card, CardContent, CardHeader, CardTitle } from "@repo/ui";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { AGGREGATOR_IDS, AGGREGATOR_LABELS, BOARD_LABELS, BOARD_SOURCES } from "@/lib/ats/sources";
import type { linkedinSavedSearches, trackedBoards } from "@/lib/db/schema";
import {
  addBoard,
  addSavedSearch,
  deleteBoard,
  deleteSavedSearch,
  pasteJob,
  runSavedSearchAction,
  setBoardActive,
  syncAggregator,
  syncBoard,
  toggleAggregatorAutoSync,
  toggleBoardAutoSync,
  toggleSavedSearchAutoSync,
} from "./actions";
import {
  EXPERIENCE_OPTIONS,
  JOB_TYPE_OPTIONS,
  POSTED_WITHIN_OPTIONS,
  WORKPLACE_OPTIONS,
  inputClass,
} from "./options";

/** The collapsible "Manage job sources" panel on /jobs: boards, aggregators, LinkedIn searches, paste a job. */
export function JobSources({
  boards,
  savedSearches,
  aggregatorAutoSync,
}: {
  boards: (typeof trackedBoards.$inferSelect)[];
  savedSearches: (typeof linkedinSavedSearches.$inferSelect)[];
  /** Aggregator id → auto-sync enabled; a missing id means enabled. */
  aggregatorAutoSync: Map<string, boolean>;
}) {
  const noSources = boards.length === 0 && savedSearches.length === 0;
  const isAggregatorAutoSyncOn = (id: string) => aggregatorAutoSync.get(id) ?? true;

  return (
    <details open={noSources} className="group rounded-lg border border-border">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 marker:content-none">
        <span className="text-sm font-medium">Manage job sources</span>
        <span className="flex items-center gap-2 text-xs text-muted">
          {boards.length} board{boards.length === 1 ? "" : "s"} · {savedSearches.length} LinkedIn
          search
          {savedSearches.length === 1 ? "" : "es"}
          <span className="inline-block transition-transform group-open:rotate-180">▾</span>
        </span>
      </summary>

      <div className="space-y-4 border-t border-border p-4 pt-4">
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Track a company job board</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <ActionForm
                action={addBoard}
                submitLabel="Track"
                pendingText="Checking board…"
                size="sm"
                className="flex flex-wrap gap-2"
              >
                <select name="source" className={`${inputClass} w-auto`}>
                  {BOARD_SOURCES.map((source) => (
                    <option key={source} value={source}>
                      {BOARD_LABELS[source]}
                    </option>
                  ))}
                </select>
                <input
                  name="boardToken"
                  placeholder="board token / site slug"
                  required
                  className={`${inputClass} flex-1`}
                />
                <input
                  name="companyName"
                  placeholder="Company name"
                  required
                  className={`${inputClass} flex-1`}
                />
              </ActionForm>
              <p className="text-xs text-muted">
                The token is the name in the company&apos;s careers URL: boards.greenhouse.io/
                <b>token</b>, jobs.lever.co/<b>token</b>, jobs.ashbyhq.com/<b>token</b>.
              </p>

              {boards.length > 0 ? (
                <ul className="space-y-2">
                  {boards.map((board) => (
                    <li
                      key={board.id}
                      className="flex items-center justify-between gap-2 rounded-md border border-border p-2 text-sm"
                    >
                      <span className="min-w-0 truncate">
                        {board.companyName} <Badge variant="outline">{board.source}</Badge>{" "}
                        {board.active ? (
                          <Badge variant="accent">active</Badge>
                        ) : (
                          <Badge variant="default" className="text-muted">
                            paused
                          </Badge>
                        )}{" "}
                        {board.active && !board.autoSyncEnabled ? (
                          <Badge variant="default" className="text-muted">
                            auto-sync off
                          </Badge>
                        ) : null}
                      </span>
                      <div className="flex shrink-0 items-center gap-2">
                        {board.active ? (
                          <ActionForm
                            action={syncBoard}
                            hiddenFields={{ boardId: board.id }}
                            submitLabel="Sync"
                            pendingText="Syncing…"
                            variant="outline"
                            size="sm"
                          />
                        ) : null}
                        {board.active ? (
                          <form action={toggleBoardAutoSync}>
                            <input type="hidden" name="boardId" value={board.id} />
                            <input
                              type="hidden"
                              name="autoSyncEnabled"
                              value={board.autoSyncEnabled ? "false" : "true"}
                            />
                            <SubmitButton size="sm" variant="ghost" pendingText="…">
                              {board.autoSyncEnabled ? "Disable auto-sync" : "Enable auto-sync"}
                            </SubmitButton>
                          </form>
                        ) : null}
                        <form action={setBoardActive}>
                          <input type="hidden" name="boardId" value={board.id} />
                          <input
                            type="hidden"
                            name="active"
                            value={board.active ? "false" : "true"}
                          />
                          <SubmitButton
                            size="sm"
                            variant="ghost"
                            pendingText={board.active ? "Untracking…" : "Retracking…"}
                          >
                            {board.active ? "Untrack" : "Retrack"}
                          </SubmitButton>
                        </form>
                        {!board.active ? (
                          <form action={deleteBoard}>
                            <input type="hidden" name="boardId" value={board.id} />
                            <SubmitButton size="sm" variant="ghost" pendingText="Deleting…">
                              Delete
                            </SubmitButton>
                          </form>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted">No boards tracked yet — add one above.</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Aggregators</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {AGGREGATOR_IDS.map((id) => (
                <div key={id} className="flex flex-wrap items-center gap-2">
                  <span className="text-sm">
                    {AGGREGATOR_LABELS[id]}{" "}
                    {!isAggregatorAutoSyncOn(id) ? (
                      <Badge variant="default" className="text-muted">
                        auto-sync off
                      </Badge>
                    ) : null}
                  </span>
                  <ActionForm
                    action={syncAggregator}
                    hiddenFields={{ source: id }}
                    submitLabel="Sync"
                    pendingText="Syncing…"
                    variant="outline"
                    size="sm"
                  />
                  <form action={toggleAggregatorAutoSync}>
                    <input type="hidden" name="id" value={id} />
                    <input
                      type="hidden"
                      name="autoSyncEnabled"
                      value={isAggregatorAutoSyncOn(id) ? "false" : "true"}
                    />
                    <SubmitButton size="sm" variant="ghost" pendingText="…">
                      {isAggregatorAutoSyncOn(id) ? "Disable auto-sync" : "Enable auto-sync"}
                    </SubmitButton>
                  </form>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">LinkedIn saved searches</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <form action={addSavedSearch} className="grid gap-2 sm:grid-cols-2">
              <input name="name" placeholder="Search name" required className={inputClass} />
              <input name="keywords" placeholder="Keywords" className={inputClass} />
              <input name="location" placeholder="Location (e.g. Türkiye)" className={inputClass} />
              <select name="postedWithin" className={`${inputClass}`} defaultValue="">
                <option value="">Posted anytime</option>
                {POSTED_WITHIN_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    Last {value}
                  </option>
                ))}
              </select>
              <select name="experience" className={inputClass} defaultValue="">
                <option value="">Any experience</option>
                {EXPERIENCE_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
              <div className="flex flex-wrap gap-2 text-xs text-muted sm:col-span-2">
                {WORKPLACE_OPTIONS.map((value) => (
                  <label key={value} className="flex items-center gap-1">
                    <input type="checkbox" name="workplace" value={value} /> {value}
                  </label>
                ))}
                {JOB_TYPE_OPTIONS.map((value) => (
                  <label key={value} className="flex items-center gap-1">
                    <input type="checkbox" name="jobType" value={value} /> {value}
                  </label>
                ))}
                <label className="flex items-center gap-1">
                  <input type="checkbox" name="easyApplyOnly" /> Easy Apply only
                </label>
                <label className="flex items-center gap-1">
                  <input type="checkbox" name="fewApplicants" /> Few applicants
                </label>
              </div>
              <SubmitButton size="sm" pendingText="Saving…" className="sm:col-span-2 w-fit">
                Save search
              </SubmitButton>
            </form>

            {savedSearches.length > 0 ? (
              <ul className="space-y-2">
                {savedSearches.map((search) => (
                  <li
                    key={search.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-2 text-sm"
                  >
                    <span className="min-w-0 truncate">
                      {search.name}{" "}
                      <span className="text-xs text-muted">
                        {search.keywords || "any keywords"}
                        {search.location ? ` · ${search.location}` : ""}
                      </span>{" "}
                      {!search.active ? (
                        <Badge variant="default" className="text-muted">
                          auto-sync off
                        </Badge>
                      ) : null}
                    </span>
                    <div className="flex shrink-0 items-center gap-2">
                      <ActionForm
                        action={runSavedSearchAction}
                        hiddenFields={{ searchId: search.id }}
                        submitLabel="Run"
                        pendingText="Running…"
                        variant="outline"
                        size="sm"
                        className="inline-flex flex-wrap items-center gap-2"
                      />
                      <form action={toggleSavedSearchAutoSync}>
                        <input type="hidden" name="searchId" value={search.id} />
                        <input
                          type="hidden"
                          name="active"
                          value={search.active ? "false" : "true"}
                        />
                        <SubmitButton size="sm" variant="ghost" pendingText="…">
                          {search.active ? "Disable auto-sync" : "Enable auto-sync"}
                        </SubmitButton>
                      </form>
                      <form action={deleteSavedSearch}>
                        <input type="hidden" name="searchId" value={search.id} />
                        <SubmitButton size="sm" variant="ghost" pendingText="Deleting…">
                          Delete
                        </SubmitButton>
                      </form>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted">No saved searches yet — add one above.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Paste a job</CardTitle>
          </CardHeader>
          <CardContent>
            <ActionForm
              action={pasteJob}
              submitLabel="Add job"
              pendingText="Adding…"
              size="sm"
              className="space-y-2"
            >
              <input name="title" placeholder="Title" required className={inputClass} />
              <input name="company" placeholder="Company" required className={inputClass} />
              <input name="url" placeholder="URL (optional)" className={inputClass} />
              <textarea
                name="rawText"
                placeholder="Paste job description"
                required
                rows={4}
                className={inputClass}
              />
            </ActionForm>
          </CardContent>
        </Card>
      </div>
    </details>
  );
}
