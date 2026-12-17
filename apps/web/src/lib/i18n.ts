import { site, type SiteData } from "./site";
import { siteTr } from "./site-tr";

export const locales = ["en", "tr"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "en";

/** Homepage path for each locale. English stays at the root. */
export const homePath: Record<Locale, string> = { en: "/", tr: "/tr" };

/** BCP 47 tags for <html lang>, hreflang and Open Graph. */
export const htmlLang: Record<Locale, string> = { en: "en", tr: "tr" };
export const ogLocale: Record<Locale, string> = { en: "en_US", tr: "tr_TR" };

/** Which locale a pathname belongs to (`/tr` and below is Turkish). */
export function localeFromPath(pathname: string | null | undefined): Locale {
  return pathname === "/tr" || pathname?.startsWith("/tr/") ? "tr" : "en";
}

function pick<T>(map: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(map, key) ? map[key] : undefined;
}

const siteTurkish: SiteData = {
  ...site,
  title: siteTr.title,
  tagline: siteTr.tagline,
  summary: siteTr.summary,
  availability: siteTr.availability,
  stats: site.stats.map((stat, i) => ({ ...stat, label: siteTr.statLabels[i] ?? stat.label })),
  nav: site.nav.map((item) => ({ ...item, label: pick(siteTr.nav, item.label) ?? item.label })),
  skillGroups: site.skillGroups.map((group) => ({
    ...group,
    label: pick(siteTr.skillGroups, group.label) ?? group.label,
  })),
  languages: siteTr.languages,
  experience: site.experience.map((job) => ({ ...job, ...pick(siteTr.experience, job.company) })),
  education: site.education.map((edu) => ({ ...edu, ...pick(siteTr.education, edu.degree) })),
  projects: site.projects.map((project) => ({
    ...project,
    description: pick(siteTr.projects, project.name) ?? project.description,
  })),
  socials: site.socials.map((social) => ({
    ...social,
    label: pick(siteTr.socials, social.label) ?? social.label,
  })),
};

/** Profile content in the given language. */
export function getSite(locale: Locale): SiteData {
  return locale === "tr" ? siteTurkish : site;
}

/** Interface strings that aren't profile content. */
export const ui = {
  en: {
    getInTouch: "Get in touch",
    downloadCv: "Download CV",
    downloadCvTitle: undefined as string | undefined,
    details: "details ↓",
    languages: "languages:",
    education: "Education",
    certificates: "Certificates",
    verifyCredential: "Verify credential",
    viewPdf: "View PDF",
    experience: "Experience",
    skills: "Skills",
    projects: "Projects",
    contactIndex: "04 / contact",
    contactTitle: "Get in touch",
    contactBody: "Open to back-end and full-stack roles. Email is the fastest way to reach me.",
    projectsStat: "personal and AI projects built",
    currently: "Currently",
    recentlyShipped: "Recently shipped",
    builtWith: "built with next.js · turborepo · tailwind",
    switchTo: "TR",
    switchToLabel: "Bu sayfanın Türkçesi",
    description: `${site.name} is a backend engineer based in ${site.location} with 10+ years of experience, specializing in Node.js, TypeScript, event-driven microservices, and LLM-powered applications.`,
    ogFooter: `${site.location} · 10+ years experience`,
  },
  tr: {
    getInTouch: "İletişime geçin",
    downloadCv: "CV İndir (EN)",
    downloadCvTitle: "CV İngilizcedir" as string | undefined,
    details: "detaylar ↓",
    languages: "diller:",
    education: "Eğitim",
    certificates: "Sertifikalar",
    verifyCredential: "Sertifikayı doğrula",
    viewPdf: "PDF'i gör",
    experience: "Deneyim",
    skills: "Yetenekler",
    projects: "Projeler",
    contactIndex: "04 / iletişim",
    contactTitle: "İletişime geçin",
    contactBody: "Backend ve full-stack rollere açığım. Bana ulaşmanın en hızlı yolu e-posta.",
    projectsStat: "kişisel ve yapay zekâ projesi",
    currently: "Şu anda",
    recentlyShipped: "Son yayınlanan",
    builtWith: "next.js · turborepo · tailwind ile yapıldı",
    switchTo: "EN",
    switchToLabel: "This page in English",
    description: `${site.name}, ${site.locality}'de yaşayan, 10 yılı aşkın deneyime sahip bir backend mühendisi. Node.js, TypeScript, olay güdümlü mikroservisler ve LLM tabanlı uygulamalar üzerine uzmanlaşmıştır.`,
    ogFooter: `${site.location} · 10+ yıl deneyim`,
  },
} satisfies Record<Locale, Record<string, string | undefined>>;
