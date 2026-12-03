import { describe, expect, it } from "vitest";
import { htmlToPlainText } from "../html";

describe("htmlToPlainText", () => {
  it("strips real tags and decodes entities", () => {
    expect(htmlToPlainText("<p>Fish &amp; chips</p><p>Second</p>")).toBe("Fish & chips\n\nSecond");
  });

  it("unescapes entity-escaped HTML (Greenhouse) before stripping tags", () => {
    expect(htmlToPlainText("&lt;p&gt;Hello &amp;amp; welcome&lt;/p&gt;&lt;ul&gt;&lt;li&gt;Go&lt;/li&gt;&lt;/ul&gt;")).toBe(
      "Hello & welcome\n\nGo",
    );
  });

  it("leaves escaped text alone when the input also has real tags", () => {
    expect(htmlToPlainText("<p>Use &lt;div&gt; elements</p>")).toBe("Use <div> elements");
  });
});
