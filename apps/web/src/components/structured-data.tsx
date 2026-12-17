import { getSite, homePath, htmlLang, type Locale } from "@/lib/i18n";
import { siteUrl } from "@/lib/seo";

/**
 * JSON-LD structured data (schema.org) describing the person and the site.
 * Helps search engines build a rich, accurate knowledge panel for the name.
 */
export function StructuredData({ locale = "en" }: { locale?: Locale }) {
  const site = getSite(locale);
  const pageUrl = new URL(homePath[locale], siteUrl).toString().replace(/\/$/, "");
  const graph = [
    {
      "@type": "Person",
      "@id": `${siteUrl}/#person`,
      name: site.name,
      url: siteUrl,
      email: `mailto:${site.email}`,
      jobTitle: site.title,
      description: site.summary,
      address: {
        "@type": "PostalAddress",
        addressLocality: site.locality,
        addressCountry: site.country,
      },
      knowsAbout: site.skillGroups.flatMap((group) => group.items),
      alumniOf: {
        "@type": "CollegeOrUniversity",
        name: "Izmir Institute of Technology",
      },
      sameAs: site.socials
        .filter((social) => social.href.startsWith("http"))
        .map((social) => social.href),
    },
    {
      "@type": "WebSite",
      "@id": `${pageUrl}/#website`,
      url: pageUrl,
      name: `${site.name} — ${site.title}`,
      description: site.summary,
      inLanguage: htmlLang[locale],
      publisher: { "@id": `${siteUrl}/#person` },
    },
  ];

  const jsonLd = { "@context": "https://schema.org", "@graph": graph };

  return (
    <script
      type="application/ld+json"
      // Structured data must be inlined as raw JSON for crawlers to read it.
      dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
    />
  );
}
