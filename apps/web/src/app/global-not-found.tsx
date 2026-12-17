import type { Metadata } from "next";
import Link from "next/link";
import { fontVariables } from "@/app/fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: "404 — Page not found",
  description: "The page you are looking for does not exist.",
};

// Used for URLs that match no route. The app has one root layout per language
// (app/(en), app/(tr)), so this page brings its own <html>. Bilingual on purpose.
export default function GlobalNotFound() {
  return (
    <html lang="en" className={`dark ${fontVariables} h-full antialiased`}>
      <body className="grid min-h-full place-items-center bg-background p-8 text-foreground">
        <main className="flex max-w-md flex-col gap-4 text-center">
          <p className="font-mono text-sm text-accent">404</p>
          <h1 className="text-3xl font-semibold tracking-tight">Page not found</h1>
          <p className="text-muted" lang="tr">
            Sayfa bulunamadı.
          </p>
          <p className="flex justify-center gap-4 pt-2 font-mono text-sm">
            <Link href="/" className="text-accent hover:underline">
              ← Home
            </Link>
            <a href="/tr" hrefLang="tr" lang="tr" className="text-accent hover:underline">
              Ana sayfa
            </a>
          </p>
        </main>
      </body>
    </html>
  );
}
