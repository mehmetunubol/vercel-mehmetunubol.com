import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { parseAshbyJobs } from "@/lib/ats/ashby";
import {
  parseHimalayasJobs,
  parseJobicyJobs,
  parseLooseDate,
  parseRemotiveJobs,
} from "@/lib/ats/remote-boards";
import { preferenceWhereClause } from "@/lib/preferences";

describe("parseLooseDate", () => {
  it("reads ISO, space-separated (UTC), unix seconds and ms; rejects junk", () => {
    expect(parseLooseDate("2026-12-01T10:00:00")?.toISOString()).toBe("2026-12-01T10:00:00.000Z");
    expect(parseLooseDate("2026-12-01 10:00:00")?.toISOString()).toBe("2026-12-01T10:00:00.000Z");
    expect(parseLooseDate(1_764_583_200)?.toISOString()).toBe("2025-12-01T10:00:00.000Z");
    expect(parseLooseDate(1_764_583_200_000)?.toISOString()).toBe("2025-12-01T10:00:00.000Z");
    expect(parseLooseDate("not a date")).toBeUndefined();
    expect(parseLooseDate(null)).toBeUndefined();
  });
});

describe("remote board parsers", () => {
  it("parses Remotive and keeps the region in a Remote location", () => {
    const jobs = parseRemotiveJobs({
      "job-count": 2,
      jobs: [
        {
          id: 123,
          url: "https://remotive.com/remote-jobs/software-dev/eng-123",
          title: "Backend Engineer",
          company_name: "Acme &amp; Co",
          candidate_required_location: "Europe",
          publication_date: "2026-12-01T10:00:00",
          description: "<p>Build <b>things</b></p>",
        },
        { id: 124, title: "No url" },
      ],
    });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      source: "remotive",
      externalId: "123",
      company: "Acme & Co",
      location: "Remote (Europe)",
    });
    expect(jobs[0]!.rawDescription).toContain("Build");
    expect(jobs[0]!.postedAt?.toISOString()).toBe("2026-12-01T10:00:00.000Z");
  });

  it("parses Himalayas; no restriction means worldwide", () => {
    const jobs = parseHimalayasJobs({
      jobs: [
        {
          guid: "https://himalayas.app/companies/acme/jobs/eng",
          title: "Engineer",
          companyName: "Acme",
          locationRestrictions: ["Germany", "Turkey"],
          pubDate: 1_764_583_200,
          description: "<p>Hi</p>",
        },
        {
          guid: "https://himalayas.app/companies/b/jobs/x",
          applicationLink: "https://b.example/apply",
          title: "Designer",
          companyName: "B",
          locationRestrictions: [],
        },
      ],
    });
    expect(jobs.map((job) => job.location)).toEqual([
      "Remote (Germany, Turkey)",
      "Remote (Worldwide)",
    ]);
    expect(jobs[1]!.url).toBe("https://b.example/apply");
    expect(jobs[0]!.externalId).toBe("https://himalayas.app/companies/acme/jobs/eng");
  });

  it("parses Jobicy", () => {
    const jobs = parseJobicyJobs({
      jobs: [
        {
          id: 99,
          url: "https://jobicy.com/jobs/99-eng",
          jobTitle: "Engineer",
          companyName: "Acme",
          jobGeo: "EMEA",
          jobDescription: "<p>x</p>",
          pubDate: "2026-12-01 10:00:00",
        },
      ],
    });
    expect(jobs[0]).toMatchObject({
      source: "jobicy",
      externalId: "99",
      location: "Remote (EMEA)",
    });
  });

  it("returns nothing for a response without a jobs list", () => {
    expect(parseRemotiveJobs({ error: "nope" })).toEqual([]);
    expect(parseJobicyJobs(null)).toEqual([]);
  });
});

describe("parseAshbyJobs", () => {
  it("skips unlisted postings and marks remote ones", () => {
    const jobs = parseAshbyJobs(
      {
        jobs: [
          {
            id: "a1",
            title: "Platform Engineer",
            location: "Berlin",
            secondaryLocations: [{ location: "Amsterdam" }],
            isRemote: true,
            jobUrl: "https://jobs.ashbyhq.com/acme/a1",
            descriptionPlain: "Plain text",
            publishedAt: "2026-11-30T09:00:00.000+00:00",
          },
          { id: "a2", title: "Hidden", jobUrl: "https://x", isListed: false },
        ],
      },
      "Acme",
    );
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      source: "ashby",
      company: "Acme",
      location: "Remote (Berlin / Amsterdam)",
      rawDescription: "Plain text",
    });
  });

  it("throws on a malformed response so a bad board token is reported", () => {
    expect(() => parseAshbyJobs({}, "Acme")).toThrow();
  });
});

describe("remote regions preference", () => {
  const render = (regions: string[]) => {
    const clause = preferenceWhereClause({
      keywords: [],
      excludeKeywords: [],
      locations: [],
      remoteOnly: true,
      remoteRegions: regions,
    });
    return new PgDialect().sqlToQuery(clause!);
  };

  it("adds a region condition only when regions are set", () => {
    expect(render([]).params).not.toContain("%europe%");
    const withRegions = render(["europe", "turkey"]);
    expect(withRegions.params).toEqual(expect.arrayContaining(["%europe%", "%turkey%", "remote"]));
    expect(withRegions.sql).toContain('"jobs"."location" is null');
  });
});
