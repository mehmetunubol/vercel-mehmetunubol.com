import { describe, expect, it } from "vitest";
import { extractApplyContacts, mailtoHref } from "@/lib/apply-contacts";
import {
  extractHrefs,
  parseHiringComments,
  parseHiringHeader,
  pickLatestHiringThread,
} from "@/lib/ats/hackernews";

describe("pickLatestHiringThread", () => {
  it("picks the newest Who is hiring story, ignoring other whoishiring posts", () => {
    const id = pickLatestHiringThread({
      hits: [
        { objectID: "1", title: "Ask HN: Who is hiring? (November 2026)", created_at_i: 100 },
        {
          objectID: "2",
          title: "Ask HN: Who wants to be hired? (December 2026)",
          created_at_i: 300,
        },
        { objectID: "3", title: "Ask HN: Who is hiring? (December 2026)", created_at_i: 200 },
        { objectID: "4", title: "Ask HN: Freelancer? Seeking freelancer?", created_at_i: 400 },
      ],
    });
    expect(id).toBe("3");
    expect(pickLatestHiringThread({})).toBeUndefined();
  });
});

describe("parseHiringHeader", () => {
  it("splits the Company | Role | Location | REMOTE convention", () => {
    expect(
      parseHiringHeader(
        "Acme Corp | Senior Backend Engineer | Berlin, Germany | REMOTE (EU) | €90k-120k | https://acme.dev/jobs",
      ),
    ).toEqual({
      company: "Acme Corp",
      title: "Senior Backend Engineer",
      location: "Remote (Berlin, Germany, REMOTE (EU))",
    });
  });

  it("keeps onsite locations as they are", () => {
    expect(parseHiringHeader("Foo | Staff Engineer, Designer | New York, NY | ONSITE")).toEqual({
      company: "Foo",
      title: "Staff Engineer, Designer",
      location: "New York, NY, ONSITE",
    });
  });

  it("falls back to the first line when there is no pipe header", () => {
    expect(parseHiringHeader("We are hiring engineers in Paris")).toEqual({
      company: "Unknown",
      title: "We are hiring engineers in Paris",
    });
  });
});

describe("parseHiringComments", () => {
  it("turns top-level comments into jobs, skipping deleted ones and keeping full links", () => {
    const jobs = parseHiringComments({
      id: 9,
      children: [
        {
          id: 101,
          author: "acme",
          created_at: "2026-12-01T16:00:00.000Z",
          text: 'Acme | Backend Engineer | REMOTE (Worldwide)<p>We build things.<p>Apply: <a href="https:&#x2F;&#x2F;acme.dev&#x2F;careers&#x2F;backend-engineer-123">https:&#x2F;&#x2F;acme.dev&#x2F;careers&#x2F;back...</a> or jobs@acme.dev',
          children: [{ id: 102, author: "x", text: "reply" }],
        },
        { id: 103, author: null, text: null },
      ],
    });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      source: "hackernews",
      externalId: "101",
      url: "https://news.ycombinator.com/item?id=101",
      company: "Acme",
      title: "Backend Engineer",
      location: "REMOTE (Worldwide)",
    });
    expect(jobs[0]!.rawDescription).toContain("We build things.");
    expect(jobs[0]!.rawDescription).toContain("https://acme.dev/careers/backend-engineer-123");
  });

  it("throws when the thread has no comment list", () => {
    expect(() => parseHiringComments({})).toThrow();
  });

  it("extracts decoded http(s) hrefs only", () => {
    expect(
      extractHrefs('<a href="https:&#x2F;&#x2F;a.io&#x2F;x">a</a> <a href="mailto:x@y.z">m</a>'),
    ).toEqual(["https://a.io/x"]);
  });
});

describe("extractApplyContacts", () => {
  it("finds plain and obfuscated e-mails, and ranks apply links first", () => {
    const contacts = extractApplyContacts(
      "Email jobs@acme.dev or hiring [at] foo [dot] io, or ping bob at bar dot co. " +
        "Join us at acme.com. See https://acme.dev/blog and https://acme.dev/careers/1. " +
        "https://news.ycombinator.com/item?id=1",
    );
    expect(contacts.emails).toEqual(["jobs@acme.dev", "hiring@foo.io", "bob@bar.co"]);
    expect(contacts.links).toEqual(["https://acme.dev/careers/1", "https://acme.dev/blog"]);
  });

  it("leaves a long body out of the mailto link", () => {
    expect(mailtoHref("a@b.co", "Hi there", "short")).toBe(
      "mailto:a@b.co?subject=Hi%20there&body=short",
    );
    expect(mailtoHref("a@b.co", "Hi", "x".repeat(5000))).toBe("mailto:a@b.co?subject=Hi");
  });
});
