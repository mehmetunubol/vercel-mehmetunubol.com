"use client";

import { useEffect, useRef, useState } from "react";
import { useMotionOk } from "@/hooks/use-motion-ok";

export interface Stat {
  value: number;
  suffix?: string;
  label: string;
}

const COUNT_MS = 1400;

function CountUp({ value, run }: { value: number; run: boolean }) {
  const [shown, setShown] = useState(value);

  useEffect(() => {
    if (!run) return;
    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / COUNT_MS);
      setShown(Math.round(value * (1 - (1 - t) ** 3)));
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [run, value]);

  return <>{shown}</>;
}

/**
 * A row of facts with numbers that count up and rules that draw in when the
 * row scrolls into view. Server HTML and reduced motion show final values.
 */
export function StatsStrip({ stats }: { stats: readonly Stat[] }) {
  const motionOk = useMotionOk();
  const ref = useRef<HTMLDivElement>(null);
  const [run, setRun] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!motionOk || !el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setRun(true);
          observer.disconnect();
        }
      },
      { threshold: 0.4 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [motionOk]);

  return (
    <div
      ref={ref}
      data-run={motionOk ? run : "static"}
      className="stats-strip grid grid-cols-2 gap-x-6 gap-y-10 lg:grid-cols-4"
    >
      {stats.map((stat, i) => (
        <div key={stat.label} className="flex flex-col gap-3">
          <span className="stats-rule" style={{ transitionDelay: `${i * 120}ms` }} />
          <span className="font-mono text-4xl font-semibold tracking-tight tabular-nums sm:text-5xl">
            {motionOk ? <CountUp value={stat.value} run={run} /> : stat.value}
            {stat.suffix ? <span className="text-accent">{stat.suffix}</span> : null}
          </span>
          <span className="max-w-[16rem] text-sm leading-snug text-muted">{stat.label}</span>
        </div>
      ))}
    </div>
  );
}
