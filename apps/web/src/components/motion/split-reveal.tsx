"use client";

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@repo/ui";

/**
 * Heading text that rises into view word by word, each word sliding up out
 * of its own clipping box. `after` (e.g. a <Stop />) renders unclipped
 * right after the last word. Server HTML and reduced motion show the
 * finished heading.
 */
export function SplitReveal({
  as: Tag = "h2",
  text,
  after,
  className,
  stagger = 70,
}: {
  as?: "h1" | "h2" | "h3";
  text: string;
  after?: ReactNode;
  className?: string;
  stagger?: number;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  const [state, setState] = useState<"static" | "hidden" | "shown">("static");

  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setState("shown");
          observer.disconnect();
        }
      },
      { rootMargin: "0px 0px -12% 0px" },
    );
    // Hide first only if the heading isn't already on screen, so nothing visible blinks out.
    const rect = el.getBoundingClientRect();
    if (rect.top > window.innerHeight * 0.88) setState("hidden");
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const words = text.split(" ");

  return (
    <Tag ref={ref} data-reveal={state} className={cn("split-reveal", className)} aria-label={text}>
      {words.map((word, i) => (
        <Fragment key={`${word}-${i}`}>
          <span aria-hidden className="split-word">
            <span className="split-word-inner" style={{ transitionDelay: `${i * stagger}ms` }}>
              {word}
            </span>
          </span>
          {/* The space sits outside the clipping box, or it collapses away. */}
          {i < words.length - 1 ? " " : null}
        </Fragment>
      ))}
      {after}
    </Tag>
  );
}
