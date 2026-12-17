import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { ThemeProvider, themeInitScript } from "@repo/ui";
import { StructuredData } from "@/components/structured-data";
import { fontVariables } from "@/app/fonts";
import { htmlLang, type Locale } from "@/lib/i18n";

/**
 * The <html> shell shared by the English and Turkish root layouts
 * (`app/(en)/layout.tsx`, `app/(tr)/layout.tsx`). Each language has its own
 * root layout so the server-rendered `lang` attribute is right.
 */
export function RootDocument({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  return (
    <html
      lang={htmlLang[locale]}
      suppressHydrationWarning
      className={`dark ${fontVariables} h-full antialiased`}
    >
      {/* A root layout's <head>, not a pages-router page: next/head doesn't apply. */}
      {/* eslint-disable-next-line @next/next/no-head-element */}
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript("theme", "dark") }} />
        <StructuredData locale={locale} />
      </head>
      <body className="min-h-full">
        <ThemeProvider defaultTheme="dark">{children}</ThemeProvider>
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
