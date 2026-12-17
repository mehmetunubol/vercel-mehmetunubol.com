import type { Metadata, Viewport } from "next";
import { getSite, homePath, ogLocale, ui, type Locale } from "@/lib/i18n";
import { googleSiteVerification, keywords, siteUrl } from "@/lib/seo";

/** hreflang links between the English and Turkish homepages. Only the
 * homepages set these; other pages (the English-only blog) set their own
 * canonical URL. */
export function homeAlternates(locale: Locale): Metadata["alternates"] {
  return {
    canonical: homePath[locale],
    languages: { en: homePath.en, tr: homePath.tr, "x-default": homePath.en },
  };
}

/** Site-wide metadata for a language's root layout. */
export function rootMetadata(locale: Locale): Metadata {
  const site = getSite(locale);
  const { description } = ui[locale];
  const title = `${site.name} — ${site.title}`;
  const url = new URL(homePath[locale], siteUrl).toString();

  return {
    metadataBase: new URL(siteUrl),
    title: { default: title, template: `%s — ${site.name}` },
    description,
    keywords,
    authors: [{ name: site.name, url: siteUrl }],
    creator: site.name,
    publisher: site.name,
    applicationName: "mehmetunubol.com",
    category: "technology",
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        "max-image-preview": "large",
        "max-snippet": -1,
        "max-video-preview": -1,
      },
    },
    openGraph: {
      type: "website",
      locale: ogLocale[locale],
      alternateLocale: Object.values(ogLocale).filter((l) => l !== ogLocale[locale]),
      url,
      siteName: "mehmetunubol.com",
      title,
      description,
    },
    twitter: { card: "summary_large_image", title, description },
    ...(googleSiteVerification ? { verification: { google: googleSiteVerification } } : {}),
  };
}

export const rootViewport: Viewport = {
  colorScheme: "dark light",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#14161d" },
  ],
};
