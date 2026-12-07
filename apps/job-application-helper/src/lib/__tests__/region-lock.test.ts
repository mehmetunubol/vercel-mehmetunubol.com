import { describe, expect, it } from "vitest";
import { isNorthAmericaOnlyRemote } from "@/lib/region-lock";

const job = (
  overrides: Partial<{ source: string; location: string; title: string; rawDescription: string }>,
) =>
  ({
    source: "hackernews",
    location: undefined,
    title: "Backend Engineer",
    rawDescription: "",
    ...overrides,
  }) as Parameters<typeof isNorthAmericaOnlyRemote>[0];

describe("isNorthAmericaOnlyRemote", () => {
  it.each([
    ["Remote (US only)", ""],
    ["REMOTE (US)", ""],
    ["Remote (USA)", ""],
    ["Remote (Canada)", ""],
    ["Remote (US/Canada)", ""],
    ["REMOTE", "Acme | Engineer | REMOTE\n\nCandidates must be based in the U.S."],
    ["Remote", "We are a US-based remote team; US only."],
    ["Remote", "You must be authorized to work in the United States."],
    ["Remote", "Remote within North America."],
    ["Remote", "Requires US citizenship and an active security clearance."],
  ])("drops %s / %s", (location, rawDescription) => {
    expect(isNorthAmericaOnlyRemote(job({ location, rawDescription }))).toBe(true);
  });

  it.each([
    ["Remote (Worldwide)", "US only for this role? No — anywhere."],
    ["Remote (US, EU)", ""],
    ["REMOTE (US or Europe)", ""],
    ["Remote", "Join us based in Berlin. Remote friendly, contact us only via email."],
    ["Remote", "Our customers are in the US. We hire across EMEA."],
    ["Remote (Latin America)", ""],
    ["Remote", "Work with US-based customers. Open to candidates in Europe and Turkey."],
  ])("keeps %s / %s", (location, rawDescription) => {
    expect(isNorthAmericaOnlyRemote(job({ location, rawDescription }))).toBe(false);
  });

  it("ignores non-remote postings (handled by location preferences)", () => {
    expect(
      isNorthAmericaOnlyRemote(
        job({ source: "greenhouse", location: "New York, NY", rawDescription: "US only" }),
      ),
    ).toBe(false);
  });

  it("treats remote-only sources as remote even without the word", () => {
    expect(isNorthAmericaOnlyRemote(job({ source: "remotive", location: "Remote (USA)" }))).toBe(
      true,
    );
  });
});
