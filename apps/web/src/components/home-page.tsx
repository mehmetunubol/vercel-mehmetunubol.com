import { Badge, Reveal, Shell, cn } from "@repo/ui";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { SectionHeading } from "@/components/section-heading";
import { RotatingWord } from "@/components/rotating-word";
import { CurrentFocusCard } from "@/components/current-focus-card";
import { SiteBackground } from "@/components/site-background";
import { SmoothScroll } from "@/components/motion/smooth-scroll";
import { Glider, Stop } from "@/components/motion/glider";
import { SplitReveal } from "@/components/motion/split-reveal";
import { StatsStrip } from "@/components/motion/stats-strip";
import { TimelineProgress } from "@/components/motion/timeline-progress";
import { Magnetic } from "@/components/motion/magnetic";
import { getSite, ui, type Locale } from "@/lib/i18n";
import type { SiteData } from "@/lib/site";
import { withUtm } from "@/lib/utm";
import { getSkillUsage, isActiveSkill } from "@/lib/skill-usage";

type Strings = (typeof ui)[Locale];

interface SectionProps {
  site: SiteData;
  t: Strings;
}

export function HomePage({ locale }: { locale: Locale }) {
  const site = getSite(locale);
  const t = ui[locale];
  return (
    <SiteBackground sectionIds={["about", "experience", "skills", "projects", "contact"]}>
      <Shell
        className="bg-transparent"
        header={<SiteHeader />}
        footer={<SiteFooter locale={locale} />}
      >
        <SmoothScroll />
        <Glider />
        <div className="flex flex-col gap-28 sm:gap-36">
          <HeroSection site={site} t={t} />
          <StatsStrip
            stats={[...site.stats, { value: site.projects.length, label: t.projectsStat }]}
          />
          <ExperienceSection site={site} t={t} />
          <SkillsSection site={site} t={t} />
          <ProjectsSection site={site} t={t} />
          <ContactSection site={site} t={t} />
        </div>
      </Shell>
    </SiteBackground>
  );
}

function HeroSection({ site, t }: SectionProps) {
  return (
    <section id="about" className="scroll-mt-24 pt-6 sm:pt-10">
      <div className="grid min-w-0 items-center gap-10 lg:grid-cols-[1.1fr_0.9fr] lg:gap-12">
        <div className="flex min-w-0 flex-col gap-5 sm:gap-6">
          <Reveal className="min-w-0">
            <Badge variant="accent">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-accent" />
              </span>
              {site.availability.split(" · ")[0]}
            </Badge>
          </Reveal>

          <Reveal delayMs={80} className="min-w-0">
            <p className="break-words font-mono text-sm text-muted">
              <span className="text-accent">const</span> role ={" "}
              <span className="text-foreground">
                &quot;
                <RotatingWord words={[site.title, ...site.skills]} />
                &quot;
              </span>
            </p>
          </Reveal>

          <Reveal delayMs={140} className="min-w-0">
            <h1 className="text-gradient text-4xl font-bold leading-[1.05] tracking-tight break-words sm:text-5xl lg:text-6xl">
              {site.name}
              <Stop />
            </h1>
          </Reveal>

          <Reveal delayMs={200} className="min-w-0">
            <p className="max-w-xl text-base leading-relaxed text-muted sm:text-lg">
              {site.summary}
            </p>
          </Reveal>

          <Reveal delayMs={260} className="min-w-0">
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Magnetic>
                <a
                  href={`mailto:${site.email}`}
                  className="group inline-flex h-11 items-center justify-center gap-2 rounded-md bg-accent px-5 text-sm font-medium text-accent-foreground shadow-lg shadow-transparent transition-shadow duration-300 hover:shadow-accent/40"
                >
                  {t.getInTouch}
                  <span aria-hidden className="transition-transform group-hover:translate-x-0.5">
                    &rarr;
                  </span>
                </a>
              </Magnetic>
              <a
                href="https://www.linkedin.com/in/mehmet-unubol"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-11 items-center justify-center rounded-md border border-border px-5 text-sm font-medium transition-colors hover:border-accent/40 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                LinkedIn
              </a>
              <Magnetic>
                <a
                  href="/MehmetUnubol_CV.pdf"
                  download
                  title={t.downloadCvTitle}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-md border border-border px-5 text-sm font-medium transition-colors hover:border-accent/40 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  {t.downloadCv}
                  <span aria-hidden>↓</span>
                </a>
              </Magnetic>
            </div>
          </Reveal>

          <Reveal delayMs={320} className="min-w-0">
            <p className="break-words pt-2 font-mono text-xs text-muted">
              <span className="text-accent">@</span> {site.location}
              <span className="mx-1.5">·</span>
              <a href={`mailto:${site.email}`} className="transition-colors hover:text-foreground">
                {site.email}
              </a>
            </p>
          </Reveal>
        </div>

        <Reveal delayMs={200} className="min-w-0 w-full lg:justify-self-end">
          <CurrentFocusCard
            current={site.experience[0]}
            shipped={site.projects.find((project) => project.href?.startsWith("http"))}
            labels={{ currently: t.currently, recentlyShipped: t.recentlyShipped }}
          />
        </Reveal>
      </div>
    </section>
  );
}

function ExperienceSection({ site, t }: SectionProps) {
  return (
    <section id="experience" className="flex scroll-mt-24 flex-col gap-10">
      <SectionHeading index="01" title={t.experience} />
      <div className="relative flex flex-col gap-3 border-l border-border pl-6 sm:pl-8">
        <TimelineProgress />
        {site.experience.map((job, index) => {
          const hasDetails = Boolean(job.summary || job.highlights || job.tech);
          return (
            <Reveal
              key={`${job.company}-${job.period}`}
              delayMs={index * 70}
              className="group relative"
            >
              <span
                data-timeline-dot
                className="absolute -left-[1.85rem] top-2 z-10 h-3 w-3 rounded-full border-2 border-background bg-border transition-colors duration-500 group-hover:bg-accent data-[lit=true]:bg-accent sm:-left-[2.35rem]"
              />
              <div
                tabIndex={hasDetails ? 0 : undefined}
                className="glass rounded-lg p-5 outline-none transition-all duration-300 hover:-translate-y-0.5 hover:glow-ring focus-visible:glow-ring"
              >
                <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
                  <div className="flex flex-col gap-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{job.role}</span>
                      {job.tag ? (
                        <Badge variant="outline" className="px-2 py-0 text-[0.65rem]">
                          {job.tag}
                        </Badge>
                      ) : null}
                    </div>
                    <span className="text-sm text-muted">
                      {job.company}
                      {job.location ? ` · ${job.location}` : ""}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    {hasDetails ? (
                      <span className="hidden font-mono text-[0.65rem] text-muted/60 md:inline md:group-hover:hidden md:group-focus-within:hidden">
                        {t.details}
                      </span>
                    ) : null}
                    <span className="font-mono text-xs text-muted">{job.period}</span>
                  </div>
                </div>

                {hasDetails ? (
                  <div className="grid grid-rows-[1fr] opacity-100 transition-all duration-500 ease-out md:grid-rows-[0fr] md:opacity-0 md:group-hover:grid-rows-[1fr] md:group-hover:opacity-100 md:group-focus-within:grid-rows-[1fr] md:group-focus-within:opacity-100">
                    <div className="overflow-hidden">
                      <div className="flex flex-col gap-3 pt-4">
                        {job.summary ? <p className="text-sm text-muted">{job.summary}</p> : null}
                        {job.highlights ? (
                          <ul className="flex flex-col gap-1.5 text-sm text-muted">
                            {job.highlights.map((item) => (
                              <li key={item} className="flex gap-2.5">
                                <span aria-hidden className="mt-1 text-accent">
                                  &#9656;
                                </span>
                                <span>{item}</span>
                              </li>
                            ))}
                          </ul>
                        ) : null}
                        {job.tech ? (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {job.tech.map((tech) => (
                              <span
                                key={tech}
                                className="rounded-md border border-border px-2 py-0.5 font-mono text-[0.7rem] text-muted"
                              >
                                {tech}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
            </Reveal>
          );
        })}
      </div>
    </section>
  );
}

function SkillsSection({ site, t }: SectionProps) {
  return (
    <section id="skills" className="flex scroll-mt-24 flex-col gap-10">
      <SectionHeading index="02" title={t.skills} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {site.skillGroups.map((group, index) => (
          <Reveal key={group.label} delayMs={index * 50}>
            <div className="group flex h-full flex-col gap-3 rounded-lg border border-border bg-surface p-5">
              <h3 className="font-mono text-xs uppercase tracking-widest text-accent">
                {group.label}
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {group.items.map((item) => {
                  const active = isActiveSkill(item);
                  const usage = getSkillUsage(item);
                  return (
                    <span key={item} className="group/tag relative">
                      <span
                        className={cn(
                          "rounded-md border px-2 py-1 text-xs transition-colors group-hover:text-foreground",
                          active
                            ? "border-accent-2/50 bg-accent-2/10 font-medium text-accent-2"
                            : "border-border text-muted",
                        )}
                      >
                        {item}
                      </span>
                      {usage.length > 0 ? (
                        <span className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 w-max max-w-[220px] -translate-x-1/2 rounded-md border border-border bg-background px-2.5 py-1.5 text-center text-[0.65rem] leading-snug text-foreground opacity-0 shadow-lg transition-opacity duration-200 group-hover/tag:opacity-100">
                          {usage.join(" · ")}
                        </span>
                      ) : null}
                    </span>
                  );
                })}
              </div>
            </div>
          </Reveal>
        ))}
      </div>

      <Reveal>
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs text-muted">{t.languages}</span>
          {site.languages.map((language) => (
            <Badge key={language} variant="outline">
              {language}
            </Badge>
          ))}
        </div>
      </Reveal>

      <div className="grid gap-4 sm:grid-cols-2">
        <Reveal>
          <div className="h-full rounded-lg border border-border bg-surface">
            <div className="flex flex-col gap-5 p-6">
              <h3 className="font-mono text-xs uppercase tracking-widest text-accent">
                {t.education}
              </h3>
              <div className="flex flex-col gap-5">
                {site.education.map((edu) => (
                  <div key={edu.degree} className="flex flex-col gap-1">
                    <span className="font-medium">{edu.degree}</span>
                    <span className="text-sm text-muted">{edu.school}</span>
                    <span className="font-mono text-xs text-muted">
                      {edu.period}
                      {edu.note ? ` · ${edu.note}` : ""}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </Reveal>

        <Reveal delayMs={120}>
          <div className="h-full rounded-lg border border-border bg-surface">
            <div className="flex flex-col gap-5 p-6">
              <h3 className="font-mono text-xs uppercase tracking-widest text-accent">
                {t.certificates}
              </h3>
              <ul className="flex flex-col gap-4 text-sm text-muted">
                {site.certificates.map((cert) => (
                  <li key={cert.credentialUrl} className="flex flex-col gap-1">
                    <span className="text-foreground">{cert.name}</span>
                    <span className="font-mono text-xs text-muted">
                      {cert.issuer} · {cert.date}
                    </span>
                    <span className="flex gap-3 pt-1 text-xs">
                      <a
                        href={cert.credentialUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-accent-2 hover:underline"
                      >
                        {t.verifyCredential}
                      </a>
                      {cert.pdf ? (
                        <a
                          href={cert.pdf}
                          target="_blank"
                          rel="noreferrer"
                          className="text-accent-2 hover:underline"
                        >
                          {t.viewPdf}
                        </a>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

function ProjectsSection({ site, t }: SectionProps) {
  return (
    <section id="projects" className="flex scroll-mt-24 flex-col gap-10">
      <SectionHeading index="03" title={t.projects} />
      <div className="grid gap-4 sm:grid-cols-2">
        {site.projects.map((project, index) => (
          <Reveal key={project.name} delayMs={index * 70}>
            <ProjectCard project={project} />
          </Reveal>
        ))}
      </div>
    </section>
  );
}

function ProjectCard({ project }: { project: SiteData["projects"][number] }) {
  const external = project.href?.startsWith("http");
  const content = (
    <div className="glass flex h-full flex-col gap-3 rounded-lg p-6 transition-all duration-300 hover:-translate-y-0.5 hover:glow-ring">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-medium">{project.name}</h3>
        {project.href ? (
          <span
            aria-hidden
            className="font-mono text-muted transition-transform group-hover/card:translate-x-0.5 group-hover/card:text-accent"
          >
            ↗
          </span>
        ) : null}
      </div>
      <p className="flex-1 text-sm leading-relaxed text-muted">{project.description}</p>
      <div className="flex flex-wrap gap-1.5 pt-1">
        {project.tech.map((tech) => (
          <span
            key={tech}
            className="rounded-md border border-border px-2 py-0.5 font-mono text-[0.7rem] text-muted"
          >
            {tech}
          </span>
        ))}
      </div>
    </div>
  );

  if (!project.href) {
    return content;
  }

  return (
    <a
      href={withUtm(project.href, "projects")}
      className="group/card block h-full"
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
    >
      {content}
    </a>
  );
}

function ContactSection({ site, t }: SectionProps) {
  return (
    <section id="contact" className="scroll-mt-24">
      <Reveal>
        <div className="rounded-2xl border border-border bg-surface p-8 sm:p-12">
          <div className="flex flex-col gap-4">
            <span className="font-mono text-xs text-accent">{t.contactIndex}</span>
            <SplitReveal
              text={t.contactTitle}
              after={<Stop />}
              className="max-w-xl text-3xl font-semibold tracking-tight sm:text-4xl"
            />
            <p className="max-w-xl text-lg text-muted">{t.contactBody}</p>
            <div className="flex flex-wrap items-center gap-3 pt-3">
              <Magnetic>
                <a
                  href={`mailto:${site.email}`}
                  className="inline-flex h-11 items-center justify-center rounded-md bg-accent px-5 font-mono text-sm font-medium text-accent-foreground shadow-lg shadow-transparent transition-shadow duration-300 hover:glow-ring"
                >
                  {site.email}
                </a>
              </Magnetic>
              {site.socials
                .filter((social) => social.href.startsWith("http"))
                .map((social) => (
                  <a
                    key={social.href}
                    href={social.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-11 items-center justify-center rounded-md border border-border px-5 text-sm font-medium transition-colors hover:border-accent/40"
                  >
                    {social.label}
                  </a>
                ))}
            </div>
            <p className="font-mono text-xs text-muted">{site.availability}</p>
          </div>
        </div>
      </Reveal>
    </section>
  );
}
