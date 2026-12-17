"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Header, ScrollProgress, ThemeToggle, cn } from "@repo/ui";
import { getSite, homePath, htmlLang, localeFromPath, ui, type Locale } from "@/lib/i18n";

export function SiteHeader() {
  const pathname = usePathname();
  const locale = localeFromPath(pathname);
  const site = getSite(locale);
  const home = homePath[locale];
  const isHome = pathname === home;
  const [activeSection, setActiveSection] = useState<string>("");

  useEffect(() => {
    if (!isHome) return;

    const ids = site.nav
      .filter((item) => item.href.startsWith("#"))
      .map((item) => item.href.replace("#", ""));
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActiveSection(entry.target.id);
        }
      },
      { rootMargin: "-45% 0px -50% 0px", threshold: 0 },
    );

    for (const id of ids) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [isHome, site.nav]);

  return (
    <>
      <ScrollProgress className="print:hidden" />
      <Header
        className="print:hidden bg-background/50 backdrop-blur-xl"
        brand={
          <Link href={home} className="group flex items-center gap-2 font-mono text-sm">
            <span className="grid h-6 w-6 place-items-center rounded bg-accent text-xs font-bold text-accent-foreground transition-transform group-hover:-rotate-6">
              M
            </span>
            <span className="font-semibold tracking-tight">unubol</span>
            <span className="text-accent">_</span>
          </Link>
        }
        nav={site.nav.map((item, index) => {
          const isAnchor = item.href.startsWith("#");
          // Anchor links only resolve on the homepage; elsewhere, route back to it first.
          const href = isAnchor ? (isHome ? item.href : `${home}${item.href}`) : item.href;
          const isActive = isAnchor
            ? isHome && activeSection === item.href.replace("#", "")
            : pathname === item.href || pathname.startsWith(`${item.href}/`);

          return (
            <Link
              key={item.href}
              href={href}
              className={cn(
                "relative flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 font-mono text-xs transition-colors sm:px-3",
                isActive ? "text-accent" : "text-muted hover:text-foreground",
              )}
            >
              {isActive ? (
                <motion.span
                  layoutId="nav-active-pill"
                  className="absolute inset-0 rounded-md bg-accent/10"
                  transition={{ type: "spring", stiffness: 380, damping: 32 }}
                />
              ) : null}
              <span
                className={cn(
                  "relative z-10 text-[0.65rem]",
                  isActive ? "text-accent" : "text-muted/60",
                )}
              >
                {String(index + 1).padStart(2, "0")}
              </span>
              <span className="relative z-10">{item.label}</span>
            </Link>
          );
        })}
        actions={
          <div className="flex items-center gap-1">
            <LanguageSwitch current={locale} />
            <ThemeToggle />
          </div>
        }
      />
    </>
  );
}

/**
 * Links to the homepage in the other language. A plain <a>, not <Link>: each
 * language has its own root layout, so switching is a full page load anyway.
 */
function LanguageSwitch({ current }: { current: Locale }) {
  const target: Locale = current === "tr" ? "en" : "tr";
  const t = ui[current];
  return (
    <a
      href={homePath[target]}
      hrefLang={htmlLang[target]}
      lang={htmlLang[target]}
      aria-label={t.switchToLabel}
      title={t.switchToLabel}
      className="inline-flex h-8 items-center rounded-md px-2 font-mono text-xs text-muted transition-colors hover:bg-neutral-100 hover:text-foreground dark:hover:bg-neutral-800"
    >
      {t.switchTo}
    </a>
  );
}
