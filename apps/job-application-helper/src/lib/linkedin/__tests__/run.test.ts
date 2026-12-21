import { afterEach, describe, expect, it, vi } from "vitest";

function searchPage(ids: number[]): string {
  return `<ul>${ids
    .map(
      (id) => `<li><div class="base-card job-search-card">
        <a class="base-card__full-link" href="https://www.linkedin.com/jobs/view/job-${id}"></a>
        <h3 class="base-search-card__title">Job ${id}</h3>
        <h4 class="base-search-card__subtitle">Company ${id}</h4>
      </div></li>`,
    )
    .join("")}</ul>`;
}

function detailPage(text: string): string {
  return `<div class="show-more-less-html__markup"><p>${text}</p></div>`;
}

async function loadRunner(fetchImpl: (url: string) => Response) {
  vi.doMock("@/lib/db", () => ({
    db: { select: () => ({ from: async () => [] }), update: () => ({ set: () => ({ where: async () => undefined }) }) },
  }));
  vi.doMock("@/lib/dismissed", () => ({ loadDismissedIds: async () => new Set<string>() }));
  vi.stubGlobal("fetch", vi.fn(async (url: string) => fetchImpl(url)));
  // Skip the real 2-5s pacing delays.
  vi.stubGlobal("setTimeout", (fn: () => void) => {
    fn();
    return 0 as unknown as ReturnType<typeof setTimeout>;
  });
  return import("../index");
}

const savedSearch = {
  id: "s1",
  userId: "u1",
  name: "test",
  keywords: "typescript",
  location: "",
  geoId: null,
  postedWithin: null,
  experience: null,
  jobType: [],
  workplace: [],
  easyApplyOnly: false,
  fewApplicants: false,
  sort: "DD",
  radiusMiles: null,
  active: true,
  lastRunAt: null,
  createdAt: new Date(),
};

describe("runSavedSearch", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
    vi.doUnmock("@/lib/db");
    vi.doUnmock("@/lib/dismissed");
  });

  it("keeps going when one posting's detail page fails, saving it without a description", async () => {
    const { runSavedSearch } = await loadRunner((url) => {
      if (url.includes("/search")) return new Response(searchPage([1, 2]), { status: 200 });
      if (url.endsWith("/1")) return new Response("gone", { status: 404 });
      return new Response(detailPage("Second job"), { status: 200 });
    });

    const run = await runSavedSearch(savedSearch);
    expect(run.complete).toBe(true);
    expect(run.jobs.map((job) => [job.externalId, job.rawDescription])).toEqual([
      ["1", ""],
      ["2", "Second job"],
    ]);
  });

  it("keeps the jobs fetched before a rate limit and reports it", async () => {
    const { runSavedSearch } = await loadRunner((url) => {
      if (url.includes("/search")) return new Response(searchPage([1, 2, 3]), { status: 200 });
      if (url.endsWith("/3")) return new Response("", { status: 429 });
      return new Response(detailPage("ok"), { status: 200 });
    });

    const run = await runSavedSearch(savedSearch);
    expect(run.complete).toBe(false);
    expect(run.stoppedBy).toBe("rate_limited");
    expect(run.jobs.map((job) => job.externalId)).toEqual(["1", "2"]);
  });

  it("reports a rate limit on the first search page as an empty, incomplete run", async () => {
    const { runSavedSearch } = await loadRunner(() => new Response("", { status: 429 }));

    const run = await runSavedSearch(savedSearch);
    expect(run).toEqual({ jobs: [], complete: false, stoppedBy: "rate_limited" });
  });

  it("stops at the per-run job budget", async () => {
    const { runSavedSearch } = await loadRunner((url) => {
      if (url.includes("/search")) return new Response(searchPage([1, 2, 3, 4]), { status: 200 });
      return new Response(detailPage("ok"), { status: 200 });
    });

    const run = await runSavedSearch(savedSearch, undefined, 2);
    expect(run.complete).toBe(false);
    expect(run.stoppedBy).toBe("budget");
    expect(run.jobs).toHaveLength(2);
  });

  it("reads at most MAX_PAGES_PER_RUN search pages and searches the last week by default", async () => {
    const searchUrls: string[] = [];
    let nextId = 0;
    const { runSavedSearch, MAX_PAGES_PER_RUN } = await loadRunner((url) => {
      if (url.includes("/search")) {
        searchUrls.push(url);
        return new Response(searchPage(Array.from({ length: 25 }, () => ++nextId)), { status: 200 });
      }
      return new Response(detailPage("ok"), { status: 200 });
    });

    await runSavedSearch(savedSearch, undefined, 10_000);
    expect(searchUrls).toHaveLength(MAX_PAGES_PER_RUN);
    expect(new URL(searchUrls[0] ?? "").searchParams.get("f_TPR")).toBe("r604800");
  });
});

describe("effectivePostedWithin", () => {
  it("narrows unset and month windows to a week", async () => {
    const { effectivePostedWithin } = await import("../index");
    expect(effectivePostedWithin(null)).toBe("week");
    expect(effectivePostedWithin("month")).toBe("week");
    expect(effectivePostedWithin("24h")).toBe("24h");
    expect(effectivePostedWithin("1h")).toBe("1h");
  });
});
