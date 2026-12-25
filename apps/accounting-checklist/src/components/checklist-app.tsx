"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { MonthPicker } from "@/components/month-picker";
import { ChecklistItem, type ReportLinking } from "@/components/checklist-item";
import { DefaultsPanel } from "@/components/defaults-panel";
import { PaymentsTotals } from "@/components/payments-totals";
import { StatementPanel, type ImportedMonth } from "@/components/statement-panel";
import { SpendingTrend, type TrendState } from "@/components/spending-trend";
import type { StatementAnalysis } from "@/lib/statements/analysis";
import { applyStatementAnalysis } from "@/lib/statements/autofill";
import {
  CHECKLISTS,
  CHECKLIST_KEYS,
  DEFAULT_CREDIT_CARDS,
  EMPTY_DEFAULTS,
  computeItemsTotal,
  currentMonthKey,
  emptyMonthState,
  incomingFromInvoices,
  parseChecklistDefaults,
  parseChecklistState,
  type ChecklistDefaults,
  type ChecklistKey,
  type ChecklistState,
  type MonthState,
  type RepeatableKey,
} from "@/lib/checklist";
import { createWriteQueue, enqueueWrite, flushWrites, retryUnsaved, type WriteResult } from "@/lib/write-queue";
import { MAX_UPLOAD_BYTES, describeHttpError, uploadTooLargeMessage } from "@/lib/http-errors";
import { planReportEmail } from "@/lib/report-email";
import { ChecklistStateStore } from "@/lib/state-store";
import {
  linkFile,
  linksTo,
  planRemoval,
  removeFileEntry,
  removeLinksTo,
  type ChecklistFile,
} from "@/lib/files";

function historyError(code: string | undefined, status: number | undefined): string {
  if (code === "needs_reauth") {
    return "To import your monthly reports, the app needs read-only access to your Drive — sign out and sign back in once to allow it.";
  }
  return describeHttpError("load the spending history", status);
}

const GMAIL_ERROR_MESSAGES: Record<string, string> = {
  gmail_scope: "Gmail access isn't granted yet — sign out and sign back in once to allow creating drafts.",
  gmail_auth: "Your Google session expired — sign out and sign back in.",
  gmail_api_disabled:
    "The Gmail API isn't enabled for this app's Google Cloud project — enable it in Google Cloud Console, then try again.",
  gmail_rate_limit: "Gmail is rate-limiting requests right now — wait a minute and try again.",
  no_files: "Nothing uploaded for this month yet.",
  download_failed:
    "None of this month's files could be read from Google Drive (deleted, or your session expired) — no draft was created.",
};

export function ChecklistApp() {
  const [checklist, setChecklist] = useState<ChecklistKey>("invoices");
  const [state, setState] = useState<ChecklistState | null>(null);
  const [defaults, setDefaults] = useState<ChecklistDefaults>(EMPTY_DEFAULTS);
  const [showDefaults, setShowDefaults] = useState(false);
  const [month, setMonth] = useState(() => currentMonthKey());
  const [generatingSummary, setGeneratingSummary] = useState(false);
  const [creatingDraft, setCreatingDraft] = useState(false);
  // Tagged with the month it belongs to, so it isn't shown under another
  // month after the picker changes.
  const [draftNotice, setDraftNotice] = useState<{
    month: string;
    tone: "ok" | "warn" | "error";
    text: string;
    href?: string;
  } | null>(null);
  const [invoicesState, setInvoicesState] = useState<ChecklistState | null>(null);

  const [loadError, setLoadError] = useState(false);
  // Latest copy of every loaded checklist — see lib/state-store.ts.
  const [store] = useState(() => new ChecklistStateStore());
  // Re-render after edits to a checklist that isn't on screen (e.g. linking
  // an Invoices file into Report), so "In Report" badges update.
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [fileNotice, setFileNotice] = useState<string | null>(null);
  const [invoicesError, setInvoicesError] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [statementError, setStatementError] = useState<{ month: string; text: string } | null>(null);
  const [trend, setTrend] = useState<TrendState>({ status: "loading" });
  const [trendVersion, refreshTrend] = useReducer((n: number) => n + 1, 0);
  const [imported, setImported] = useState<{ month: string; data: ImportedMonth | null } | null>(null);
  // Full breakdown of an analysed month, loaded from Drive by data file id.
  const [statementDetails, setStatementDetails] = useState<{ id: string; analysis: StatementAnalysis } | null>(null);
  // Failed background saves, per queue — drives the "not saved" banner.
  const [saveFailure, setSaveFailure] = useState<{ state?: WriteResult; defaults?: WriteResult }>({});
  const [retryingSave, setRetryingSave] = useState(false);
  // Debounced, ordered writes — see lib/write-queue.ts.
  const defaultsWrites = useRef(
    createWriteQueue<ChecklistDefaults>((r) => setSaveFailure((prev) => ({ ...prev, defaults: r.unsavedCount > 0 ? r : undefined }))),
  );
  const stateWrites = useRef(
    createWriteQueue<ChecklistState>((r) => setSaveFailure((prev) => ({ ...prev, state: r.unsavedCount > 0 ? r : undefined }))),
  );
  const unsavedFailure = saveFailure.state ?? saveFailure.defaults;

  // Closing the tab with edits still queued or unsaved would lose them.
  useEffect(() => {
    function warnIfUnsaved(e: BeforeUnloadEvent) {
      const queues = [stateWrites.current, defaultsWrites.current];
      if (queues.some((q) => q.pending || q.inFlight || q.unsaved.size > 0)) e.preventDefault();
    }
    window.addEventListener("beforeunload", warnIfUnsaved);
    return () => window.removeEventListener("beforeunload", warnIfUnsaved);
  }, []);

  async function handleRetrySave() {
    setRetryingSave(true);
    try {
      await Promise.all([retryUnsaved(stateWrites.current), retryUnsaved(defaultsWrites.current)]);
    } finally {
      setRetryingSave(false);
    }
  }
  // Which checklist is on screen, readable from async handlers that
  // started before a tab switch.
  const activeChecklist = useRef(checklist);

  useEffect(() => {
    let cancelled = false;
    const versionAtFetchStart = store.version(checklist);

    void (async () => {
      // Let this checklist's own pending saves land first, so the GET below
      // can't return data older than what the user just edited.
      await Promise.all([flushWrites(stateWrites.current), flushWrites(defaultsWrites.current)]);
      const [stateRes, defaultsRes] = await Promise.all([
        fetch(`/api/state?checklist=${checklist}`).catch(() => null),
        fetch(`/api/defaults?checklist=${checklist}`).catch(() => null),
      ]);
      // A newer tab switch superseded this load.
      if (cancelled) return;
      if (!stateRes?.ok || !defaultsRes?.ok) {
        setLoadError(true);
        return;
      }
      const [rawState, rawDefaults] = await Promise.all([stateRes.json(), defaultsRes.json()]);
      if (cancelled) return;
      setLoadError(false);
      setState(store.receive(checklist, parseChecklistState(rawState), versionAtFetchStart));
      setDefaults(parseChecklistDefaults(rawDefaults));
    })();

    return () => {
      cancelled = true;
    };
  }, [checklist, store]);

  // Payments' totals section references the matching month's SMM invoice
  // (EURO/TRY/rate) for context — fetched only while viewing Payments, and
  // refreshed whenever the viewed month changes.
  useEffect(() => {
    if (checklist !== "payments") return;
    fetch(`/api/state?checklist=invoices`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((raw) => {
        setInvoicesState(parseChecklistState(raw));
        setInvoicesError(false);
      })
      .catch(() => {
        setInvoicesState(null);
        setInvoicesError(true);
      });
  }, [checklist, month]);

  const statementFileId = checklist === "payments" ? state?.months[month]?.statement?.dataFileId : undefined;
  useEffect(() => {
    if (!statementFileId) return;
    let cancelled = false;
    fetch(`/api/statements?id=${encodeURIComponent(statementFileId)}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((analysis: StatementAnalysis) => {
        if (!cancelled) setStatementDetails({ id: statementFileId, analysis });
      })
      .catch(() => {
        if (!cancelled) setStatementError({ month, text: "Couldn't load the saved statement breakdown from Drive. Reload to try again." });
      });
    return () => {
      cancelled = true;
    };
  }, [statementFileId, month]);

  // Month-by-month history for the trend (the skill's reports + months
  // analysed here). Refetched after an analysis.
  useEffect(() => {
    if (checklist !== "payments") return;
    let cancelled = false;
    fetch("/api/statements/history")
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (cancelled) return;
        if (res.ok && body) setTrend({ status: "ready", skillFolderFound: body.skillFolderFound, months: body.months });
        else setTrend({ status: "error", message: historyError(body?.error, res.status) });
      })
      .catch(() => {
        if (!cancelled) setTrend({ status: "error", message: historyError(undefined, undefined) });
      });
    return () => {
      cancelled = true;
    };
  }, [checklist, trendVersion]);

  // A month not analysed here shows the skill's report for it, if any.
  const showImported = checklist === "payments" && state !== null && !state.months[month]?.statement;
  useEffect(() => {
    if (!showImported) return;
    let cancelled = false;
    fetch(`/api/statements/history?month=${month}`)
      .then(async (res) => {
        const body = res.ok ? await res.json().catch(() => null) : null;
        if (cancelled) return;
        setImported({
          month,
          data: body?.analysis
            ? { analysis: body.analysis, csv: body.csv, summaryPdf: body.summaryPdf, rawStatements: body.rawStatements ?? [] }
            : null,
        });
      })
      .catch(() => {
        if (!cancelled) setImported({ month, data: null });
      });
    return () => {
      cancelled = true;
    };
  }, [showImported, month]);

  // Loads another checklist's state into the store if it isn't there yet
  // (e.g. Report, while working on Invoices). Null if it can't be loaded.
  const ensureLoaded = useCallback(
    async (key: ChecklistKey): Promise<ChecklistState | null> => {
      const existing = store.get(key);
      if (existing) return existing;
      const versionAtFetchStart = store.version(key);
      await flushWrites(stateWrites.current);
      const res = await fetch(`/api/state?checklist=${key}`).catch(() => null);
      if (!res?.ok) return null;
      return store.receive(key, parseChecklistState(await res.json()), versionAtFetchStart);
    },
    [store],
  );

  // Invoices shows which uploads are already linked into Report.
  const stateLoaded = state !== null;
  useEffect(() => {
    if (checklist !== "invoices" || !stateLoaded) return;
    let cancelled = false;
    void ensureLoaded("report").then(() => {
      if (!cancelled) rerender();
    });
    return () => {
      cancelled = true;
    };
  }, [checklist, stateLoaded, ensureLoaded]);

  function selectChecklist(key: ChecklistKey) {
    // Send edits for the checklist being left right away; the load effect
    // also waits for them before fetching.
    void flushWrites(stateWrites.current);
    void flushWrites(defaultsWrites.current);
    activeChecklist.current = key;
    setState(null);
    setDefaults(EMPTY_DEFAULTS);
    setLoadError(false);
    setChecklist(key);
  }

  const persistDefaults = useCallback(
    (next: ChecklistDefaults) => {
      setDefaults(next);
      enqueueWrite(defaultsWrites.current, `/api/defaults?checklist=${checklist}`, next);
    },
    [checklist],
  );

  function handleFieldDefaultChange(key: string, value: string) {
    // Clearing a field removes the key, so the field falls back to its
    // built-in default (if any) instead of storing a blank override.
    const fields = { ...defaults.fields };
    if (value === "") delete fields[key];
    else fields[key] = value;
    void persistDefaults({ ...defaults, fields });
  }

  function handleCreditCardDefaultChange(cardId: string, patch: { amount?: string; dueDate?: string }) {
    void persistDefaults({
      ...defaults,
      creditCards: {
        ...defaults.creditCards,
        [cardId]: { ...defaults.creditCards[cardId], ...patch },
      },
    });
  }

  const items = CHECKLISTS[checklist].items;

  if (loadError) {
    return (
      <div role="alert" className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm">
        Couldn&apos;t load your checklist from Google Drive — your session may have expired. Sign out and
        sign back in, then try again.
      </div>
    );
  }

  if (!state) {
    return (
      <div className="space-y-4">
        <div className="h-9 w-48 animate-pulse rounded-lg bg-neutral-500/10" />
        <div className="space-y-4">
          {items.map((def) => (
            <div key={def.index} className="h-16 animate-pulse rounded-lg bg-neutral-500/5" />
          ))}
        </div>
      </div>
    );
  }

  const currentState = state;
  const monthState = currentState.months[month] ?? emptyMonthState();
  const doneCount = items.filter((def) => monthState.items[def.index]).length;

  // Applies an edit to the latest copy of a given checklist + month, never
  // to this render's snapshot — async handlers pass the target they
  // started on, so a finishing upload can't clobber edits made meanwhile
  // or land in whichever checklist/month is on screen by then.
  function updateMonthState(
    mutate: (prev: MonthState) => MonthState,
    target: { checklist: ChecklistKey; month: string } = { checklist, month },
  ) {
    const next = store.update(target.checklist, target.month, mutate);
    if (!next) return;
    if (activeChecklist.current === target.checklist) setState(next);
    else rerender();
    enqueueWrite(stateWrites.current, `/api/state?checklist=${target.checklist}`, next);
  }

  function handleToggle(index: number, done: boolean) {
    updateMonthState((prev) => ({ ...prev, items: { ...prev.items, [index]: done } }));
  }

  function handleFieldChange(key: string, value: string) {
    updateMonthState((prev) => ({
      ...prev,
      fields: { ...prev.fields, [key]: value },
      autoFilled: prev.autoFilled.filter((k) => k !== key),
    }));
  }

  // Resolves to an error message for the item to show, or null on success.
  async function handleUpload(index: number, file: File): Promise<string | null> {
    // Vercel rejects bodies over 4.5 MB with 413 before our route runs —
    // catch it here with a clear message instead of a failed request.
    if (file.size > MAX_UPLOAD_BYTES) return uploadTooLargeMessage(file.name, file.size);
    const target = { checklist, month };
    const def = items.find((d) => d.index === index);
    const label = def?.fileLabel ?? def?.title ?? "Attachment";
    const extension = file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".")) : "";
    const existingCount = monthState.files.filter((f) => f.itemIndex === index).length;
    const suffix = existingCount > 0 ? ` (${existingCount + 1})` : "";
    const uploadName = `${label}${suffix}${extension}`;

    const formData = new FormData();
    formData.append("file", file, uploadName);
    formData.append("month", month);
    formData.append("checklist", checklist);

    const response = await fetch("/api/upload", { method: "POST", body: formData }).catch(() => null);
    if (!response?.ok) {
      // Over the limit: say by how much. A 413 for a file under it means
      // the request with its form overhead still tipped over the edge.
      return response?.status === 413 && file.size > MAX_UPLOAD_BYTES
        ? uploadTooLargeMessage(file.name, file.size)
        : describeHttpError(`upload "${file.name}"`, response?.status);
    }
    const uploaded = (await response.json().catch(() => null)) as { id?: string; webViewLink?: string } | null;
    if (!uploaded?.id || !uploaded.webViewLink) return describeHttpError(`upload "${file.name}"`, 500);
    const { id, webViewLink } = uploaded;

    updateMonthState(
      (prev) => ({
        ...prev,
        files: [
          ...prev.files,
          { itemIndex: index, driveFileId: id, name: uploadName, webViewLink },
        ],
      }),
      target,
    );
    return null;
  }

  function handleAddEntry(key: RepeatableKey) {
    updateMonthState((prev) => ({
      ...prev,
      [key]: [...prev[key], { id: crypto.randomUUID(), label: "", amount: "", dueDate: "", done: false }],
    }));
  }

  function handleEntryChange(key: RepeatableKey, id: string, patch: Partial<MonthState[typeof key][number]>) {
    updateMonthState((prev) => {
      const exists = prev[key].some((e) => e.id === id);
      const list = exists
        ? prev[key].map((e) => (e.id === id ? { ...e, ...patch } : e))
        : [
            ...prev[key],
            {
              id,
              label: DEFAULT_CREDIT_CARDS.find((d) => d.id === id)?.label ?? "",
              amount: "",
              dueDate: "",
              done: false,
              ...patch,
            },
          ];
      return { ...prev, [key]: list, autoFilled: prev.autoFilled.filter((k) => k !== `${key}:${id}`) };
    });
  }

  async function trashDriveFile(file: ChecklistFile): Promise<void> {
    const res = await fetch("/api/files", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileId: file.driveFileId }),
    }).catch(() => null);
    if (!res?.ok) {
      setFileNotice(`"${file.name}" was removed from the checklist, but couldn't be moved to Drive's trash — delete it in Drive if you don't need it.`);
    }
  }

  async function handleRemoveFile(file: ChecklistFile) {
    const target = { checklist, month };
    setFileNotice(null);

    // Only Invoices originals can be linked elsewhere (into Report).
    let linksElsewhere = 0;
    if (!file.linkedFrom && checklist === "invoices") {
      const report = await ensureLoaded("report");
      if (!report) {
        setFileNotice("Couldn't check whether this file is used in the Report tab, so nothing was removed. Try again.");
        return;
      }
      linksElsewhere = linksTo(report.months[target.month], file.driveFileId).length;
    }

    const plan = planRemoval(file, linksElsewhere);
    const question =
      plan.kind === "unlink_only"
        ? `Remove "${file.name}" from this item?\n\nThe original stays in Invoices.`
        : `Remove "${file.name}"?\n\nThe file moves to Google Drive's trash (restorable for 30 days), and you can upload a new one.`;
    if (!window.confirm(question)) return;

    if (plan.kind === "ask") {
      const alsoReport = window.confirm(
        `"${file.name}" is also attached in the Report tab.\n\nOK: remove it there too and move the file to Drive's trash.\nCancel: remove it from Invoices only and keep it in Report.`,
      );
      updateMonthState((prev) => removeFileEntry(prev, file.itemIndex, file.driveFileId), target);
      if (alsoReport) {
        updateMonthState((prev) => removeLinksTo(prev, file.driveFileId), { checklist: "report", month: target.month });
        await trashDriveFile(file);
      }
      return;
    }

    updateMonthState((prev) => removeFileEntry(prev, file.itemIndex, file.driveFileId), target);
    if (plan.kind === "trash") await trashDriveFile(file);
  }

  async function handleAddToReport(file: ChecklistFile, targetIndex: number) {
    const target = { checklist: "report" as const, month };
    setFileNotice(null);
    if (!(await ensureLoaded("report"))) {
      setFileNotice("Couldn't load the Report tab — try again.");
      return;
    }
    updateMonthState(
      (prev) => linkFile(prev, file, targetIndex, { checklist: "invoices", itemIndex: file.itemIndex }),
      target,
    );
  }

  function handleToggleExclude(index: number, excluded: boolean) {
    updateMonthState((prev) => ({ ...prev, excludeFromTotal: { ...prev.excludeFromTotal, [index]: excluded } }));
  }

  function handleRemoveEntry(key: RepeatableKey, id: string) {
    updateMonthState((prev) => ({ ...prev, [key]: prev[key].filter((e) => e.id !== id) }));
  }

  async function handleGenerateSummary() {
    const target = { checklist, month };
    setFileNotice(null);
    // Opened during the click (a later window.open would be popup-blocked),
    // then pointed at the doc — or closed if anything fails.
    const summaryWindow = window.open("", "_blank");
    if (summaryWindow) {
      summaryWindow.opener = null;
      summaryWindow.document.write("<p style='font-family:sans-serif'>Generating summary…</p>");
    }
    const fail = (text: string) => {
      summaryWindow?.close();
      setFileNotice(text);
    };
    setGeneratingSummary(true);
    try {
      // The server builds the doc from Drive — save pending edits first so
      // the summary includes them.
      const [stateSaved, defaultsSaved] = await Promise.all([
        flushWrites(stateWrites.current),
        flushWrites(defaultsWrites.current),
      ]);
      if (!stateSaved || !defaultsSaved) {
        fail("Couldn't save your latest changes, so the summary wasn't generated. Try again.");
        return;
      }
      const response = await fetch("/api/summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month, checklist }),
      }).catch(() => null);
      if (!response?.ok) {
        fail(describeHttpError("generate the summary", response?.status));
        return;
      }
      const doc = (await response.json()) as { id: string; webViewLink: string };
      updateMonthState(
        (prev) => ({
          ...prev,
          summary: { fileId: doc.id, webViewLink: doc.webViewLink },
        }),
        target,
      );
      if (summaryWindow) summaryWindow.location.href = doc.webViewLink;
    } catch {
      fail(describeHttpError("generate the summary", 500));
    } finally {
      setGeneratingSummary(false);
    }
  }

  const STATEMENT_ERRORS: Record<string, string> = {
    no_statements: "Upload the statement PDFs under Credit cards first.",
    no_pdf_statements: "None of the uploaded statement files is a PDF.",
    statements_unreadable: "A statement file couldn't be read from Drive (deleted, or too large). Remove it and upload it again.",
    gemini_not_configured:
      "Statement analysis isn't set up yet — add a GEMINI_API_KEY (from a billing-enabled Google Cloud project) to the app's Vercel settings.",
    gemini_unavailable: "Gemini couldn't be reached or is overloaded right now. Try again in a minute.",
    gemini_unreadable: "Gemini's answer couldn't be read. Try again — if it keeps happening, the PDFs may be scanned images.",
  };

  async function handleAnalyzeStatements() {
    const target = { checklist: "payments" as const, month };
    setStatementError(null);
    setAnalyzing(true);
    try {
      // The server reads the uploaded statement list from Drive.
      const saved = await flushWrites(stateWrites.current);
      if (!saved) {
        setStatementError({ month: target.month, text: "Couldn't save your latest changes first, so nothing was analysed. Try again." });
        return;
      }
      const startedAt = Date.now();
      const res = await fetch("/api/statements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month: target.month }),
      }).catch(() => null);
      // A request that ran a while and then dropped wasn't an offline
      // device: the analysis was cut off (time limit, or the app was put in
      // the background on a phone).
      if (!res && Date.now() - startedAt > 15_000) {
        setStatementError({
          month: target.month,
          text: "The connection dropped while the statements were being analysed — keep the app open on screen until it finishes, then try again. Nothing was changed.",
        });
        return;
      }
      const body = (await res?.json().catch(() => null)) as
        | { error?: string; analysis?: StatementAnalysis; csv?: { id: string; webViewLink: string }; dataFileId?: string }
        | null;
      if (!res?.ok || !body?.analysis || !body.csv || !body.dataFileId) {
        setStatementError({
          month: target.month,
          text: (body?.error && STATEMENT_ERRORS[body.error]) ?? describeHttpError("analyse the statements", res?.status),
        });
        return;
      }
      const { analysis, csv, dataFileId } = body;
      let kept: string[] = [];
      updateMonthState((prev) => {
        const result = applyStatementAnalysis(prev, analysis, { csv, dataFileId, analyzedAt: new Date().toISOString() });
        kept = result.keptManual;
        return result.month;
      }, target);
      setStatementDetails({ id: dataFileId, analysis });
      refreshTrend();
      if (kept.length > 0) {
        setStatementError({
          month: target.month,
          text: `Kept the amounts you typed for ${kept.join(", ")}. Clear a card's amount and analyse again to fill it from the statement.`,
        });
      }
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleCreateDraft() {
    const missing = planReportEmail(items, monthState, month).missing.map((title) => `• ${title}`);
    if (
      missing.length > 0 &&
      !window.confirm(`These documents aren't uploaded yet:\n\n${missing.join("\n")}\n\nCreate the draft anyway?`)
    ) {
      return;
    }

    // Open the tab now, while the click still counts as a user gesture —
    // a window.open after the awaits below would be popup-blocked. It's
    // pointed at the draft once it exists, or closed on failure.
    const draftWindow = window.open("", "_blank");
    if (draftWindow) {
      // Sever the back-reference before it navigates anywhere, so pages
      // later opened in that tab can't redirect this one (tabnabbing).
      draftWindow.opener = null;
      draftWindow.document.write("<p style='font-family:sans-serif'>Preparing Gmail draft…</p>");
    }

    const draftMonth = month;
    setCreatingDraft(true);
    setDraftNotice(null);
    try {
      // Flush both debounced writes (e.g. an accountant email just typed in
      // the month or in Defaults) so the server reads what the user sees.
      // Also waits for a save that's already on its way to Drive.
      const [stateSaved, defaultsSaved] = await Promise.all([
        flushWrites(stateWrites.current),
        flushWrites(defaultsWrites.current),
      ]);
      if (!stateSaved || !defaultsSaved) {
        draftWindow?.close();
        setDraftNotice({
          month: draftMonth,
          tone: "error",
          text: "Couldn't save your latest changes, so no draft was created. Try again.",
        });
        return;
      }

      const response = await fetch("/api/report-draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month: draftMonth }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
        gmailUrl?: string;
        attachedCount?: number;
        linkedCount?: number;
        failed?: string[];
        to?: string | null;
      };

      if (!response.ok || !result.gmailUrl) {
        draftWindow?.close();
        setDraftNotice({
          month: draftMonth,
          tone: "error",
          text: (result.error && GMAIL_ERROR_MESSAGES[result.error]) ?? "Couldn't create the Gmail draft. Try again.",
        });
        return;
      }

      const failed = result.failed ?? [];
      const parts = [`Draft created with ${result.attachedCount} attachment(s)`];
      if (result.linkedCount) {
        // webViewLinks are private to the owner — the accountant can't open
        // them until they're shared.
        parts.push(`${result.linkedCount} too large, added as Drive links (share those files with your accountant)`);
      }
      if (failed.length > 0) parts.push(`couldn't read and left out: ${failed.join(", ")}`);
      if (!result.to) parts.push("no recipient set — add the accountant email in Defaults");
      setDraftNotice({
        month: draftMonth,
        tone: failed.length > 0 ? "warn" : "ok",
        text: `${parts.join(" · ")}.`,
        href: result.gmailUrl,
      });
      if (draftWindow) draftWindow.location.href = result.gmailUrl;
    } catch {
      draftWindow?.close();
      setDraftNotice({ month: draftMonth, tone: "error", text: "Couldn't create the Gmail draft. Try again." });
    } finally {
      setCreatingDraft(false);
    }
  }

  const allDone = doneCount === items.length;

  const reportItems = CHECKLISTS.report.items;
  const reportLinking: ReportLinking | undefined =
    checklist === "invoices"
      ? {
          targets: reportItems.filter((i) => i.hasFile).map((i) => ({ index: i.index, title: i.title })),
          linkedIn: (driveFileId) =>
            linksTo(store.get("report")?.months[month], driveFileId).map(
              (f) => reportItems.find((i) => i.index === f.itemIndex)?.title ?? "Report",
            ),
          onAdd: (file, targetIndex) => void handleAddToReport(file, targetIndex),
        }
      : undefined;

  const incoming = incomingFromInvoices(invoicesState?.months?.[month]);
  const outgoingTotal = computeItemsTotal(items, monthState, defaults, month);
  const netAmount = incoming.totalTry - outgoingTotal;

  return (
    <div className="space-y-6">
      <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-neutral-500/5 p-1">
        {CHECKLIST_KEYS.map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => selectChecklist(key)}
            className={`cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
              checklist === key
                ? "bg-accent text-accent-foreground"
                : "text-muted hover:bg-neutral-500/10 hover:text-foreground"
            }`}
          >
            {CHECKLISTS[key].title}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MonthPicker month={month} onChange={setMonth} />
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-neutral-500/10">
              <div
                className={`h-full rounded-full transition-all duration-300 ${allDone ? "bg-accent" : "bg-accent/60"}`}
                style={{ width: `${(doneCount / items.length) * 100}%` }}
              />
            </div>
            <span className="text-xs font-medium text-muted tabular-nums">
              {doneCount}/{items.length}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowDefaults((v) => !v)}
            className={`inline-flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm font-medium transition-colors duration-150 hover:bg-neutral-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
              showDefaults ? "bg-neutral-500/10" : ""
            }`}
          >
            Defaults
          </button>
          <button
            type="button"
            onClick={handleGenerateSummary}
            disabled={generatingSummary}
            className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm font-medium transition-colors duration-150 hover:bg-neutral-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:pointer-events-none disabled:opacity-50"
          >
            {generatingSummary ? "Generating…" : "Print summary"}
          </button>
          {checklist === "report" ? (
            <button
              type="button"
              onClick={handleCreateDraft}
              disabled={creatingDraft}
              className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-accent-foreground transition-opacity duration-150 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:pointer-events-none disabled:opacity-50"
            >
              {creatingDraft ? "Preparing draft…" : "Email to accountant"}
            </button>
          ) : null}
        </div>
      </div>
      {checklist === "report" && draftNotice?.month === month ? (
        <div
          role="status"
          className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border px-3 py-2 text-sm ${
            draftNotice.tone === "ok"
              ? "border-accent/30 bg-accent/5"
              : draftNotice.tone === "warn"
                ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                : "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400"
          }`}
        >
          <span>{draftNotice.text}</span>
          {draftNotice.href ? (
            <a
              href={draftNotice.href}
              target="_blank"
              rel="noreferrer"
              className="text-accent underline decoration-accent/30 underline-offset-2 hover:decoration-accent"
            >
              Open in Gmail
            </a>
          ) : null}
        </div>
      ) : null}
      {showDefaults ? (
        <DefaultsPanel
          def={CHECKLISTS[checklist]}
          defaults={defaults}
          onFieldDefaultChange={handleFieldDefaultChange}
          onCreditCardDefaultChange={handleCreditCardDefaultChange}
        />
      ) : null}
      {unsavedFailure ? (
        <div
          role="alert"
          className="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-xl flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-red-500/40 bg-background px-4 py-3 text-sm shadow-lg"
        >
          <span className="min-w-0 flex-1 text-red-600 dark:text-red-400">
            Your latest changes aren&apos;t saved. {describeHttpError("save to Google Drive", unsavedFailure.status)}
          </span>
          <button
            type="button"
            onClick={handleRetrySave}
            disabled={retryingSave}
            className="shrink-0 cursor-pointer rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-accent-foreground disabled:opacity-50"
          >
            {retryingSave ? "Retrying…" : "Retry"}
          </button>
        </div>
      ) : null}
      {fileNotice ? (
        <div role="alert" className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">
          {fileNotice}
        </div>
      ) : null}
      {monthState.summary ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <span className="text-muted">Summary ready:</span>
          <a
            href={monthState.summary.webViewLink}
            target="_blank"
            rel="noreferrer"
            className="text-accent underline decoration-accent/30 underline-offset-2 transition-colors hover:decoration-accent"
          >
            View / print
          </a>
          <a
            href={`https://docs.google.com/document/d/${monthState.summary.fileId}/export?format=pdf`}
            target="_blank"
            rel="noreferrer"
            className="text-accent underline decoration-accent/30 underline-offset-2 transition-colors hover:decoration-accent"
          >
            Download PDF
          </a>
        </div>
      ) : null}
      <div className="space-y-4">
        {items.map((def, i) => {
          // A heading wherever the section changes (e.g. one per customer).
          const startsSection = def.section !== undefined && def.section !== items[i - 1]?.section;
          const sectionItems = startsSection ? items.filter((d) => d.section === def.section) : [];
          const sectionDone = sectionItems.filter((d) => monthState.items[d.index]).length;
          return (
            <div key={def.index} className="space-y-4">
              {startsSection ? (
                <h2
                  className={`flex items-baseline justify-between gap-3 text-sm font-semibold ${i > 0 ? "pt-4" : ""}`}
                >
                  <span>{def.section}</span>
                  <span className="text-xs font-medium text-muted tabular-nums">
                    {sectionDone}/{sectionItems.length}
                  </span>
                </h2>
              ) : null}
              <ChecklistItem
                def={def}
                monthState={monthState}
                defaults={defaults}
                month={month}
                onToggle={handleToggle}
                onFieldChange={handleFieldChange}
                onUpload={handleUpload}
                onAddEntry={handleAddEntry}
                onEntryChange={handleEntryChange}
                onRemoveEntry={handleRemoveEntry}
                onRemoveFile={handleRemoveFile}
                onToggleExclude={handleToggleExclude}
                reportLinking={reportLinking}
              />
            </div>
          );
        })}
      </div>
      {checklist === "payments" ? (
        <StatementPanel
          key={month}
          statement={monthState.statement}
          statementCount={
            monthState.files.filter(
              (f) => f.itemIndex === items.find((i) => i.repeatableKey === "creditCards")?.index,
            ).length
          }
          details={
            statementDetails && statementDetails.id === monthState.statement?.dataFileId ? statementDetails.analysis : null
          }
          analyzing={analyzing}
          error={statementError?.month === month ? statementError.text : null}
          imported={imported?.month === month ? imported.data : null}
          onAnalyze={() => void handleAnalyzeStatements()}
        />
      ) : null}
      {checklist === "payments" ? <SpendingTrend trend={trend} selectedMonth={month} onSelectMonth={setMonth} /> : null}
      {checklist === "payments" ? (
        <PaymentsTotals
          incomingError={invoicesError}
          incomingEuro={incoming.euro}
          incomingRate={incoming.rate}
          brainrocketTry={incoming.brainrocketTry}
          deparsoftEuro={incoming.deparsoftEuro}
          deparsoftRate={incoming.deparsoftRate}
          deparsoftTry={incoming.deparsoftTry}
          incomingTotalTry={incoming.totalTry}
          outgoingTotal={outgoingTotal}
          netAmount={netAmount}
        />
      ) : null}
    </div>
  );
}
