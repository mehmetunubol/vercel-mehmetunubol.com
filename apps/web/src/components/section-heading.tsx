import { Reveal } from "@repo/ui";
import { Stop } from "@/components/motion/glider";
import { SplitReveal } from "@/components/motion/split-reveal";

export interface SectionHeadingProps {
  index: string;
  title: string;
}

export function SectionHeading({ index, title }: SectionHeadingProps) {
  return (
    <div className="flex flex-col gap-3">
      <Reveal>
        <span className="font-mono text-xs tracking-wide text-accent">
          {index}
          <span className="text-muted"> / {title.toLowerCase()}</span>
        </span>
      </Reveal>
      <div className="flex items-center gap-4">
        <SplitReveal
          text={title}
          after={<Stop />}
          className="text-2xl font-semibold tracking-tight sm:text-3xl"
        />
        <div className="h-px flex-1 bg-gradient-to-r from-border to-transparent" />
      </div>
    </div>
  );
}
