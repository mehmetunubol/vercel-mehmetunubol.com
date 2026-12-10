"use client";

import { useEffect, useRef } from "react";
import { motion, useScroll, useSpring } from "framer-motion";
import { useMotionOk } from "@/hooks/use-motion-ok";

/**
 * Place inside a relatively-positioned timeline (with a left border). Draws
 * an accent line down that border as the timeline scrolls past, and lights
 * each `[data-timeline-dot]` once the line reaches it.
 */
export function TimelineProgress() {
  const motionOk = useMotionOk();
  const lineRef = useRef<HTMLSpanElement>(null);
  const containerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    containerRef.current = lineRef.current?.parentElement ?? null;
  }, []);

  const { scrollYProgress } = useScroll({ target: containerRef, offset: ["start 70%", "end 55%"] });
  const scaleY = useSpring(scrollYProgress, { stiffness: 120, damping: 24, mass: 0.4 });

  useEffect(() => {
    const container = lineRef.current?.parentElement;
    if (!container) return;
    const dots = Array.from(container.querySelectorAll<HTMLElement>("[data-timeline-dot]"));
    if (!motionOk) {
      dots.forEach((dot) => (dot.dataset.lit = "true"));
      return;
    }
    const light = (progress: number) => {
      const reach = progress * container.offsetHeight;
      const top = container.getBoundingClientRect().top;
      for (const dot of dots) {
        const offset = dot.getBoundingClientRect().top - top;
        dot.dataset.lit = String(offset <= reach);
      }
    };
    light(scaleY.get());
    return scaleY.on("change", light);
  }, [motionOk, scaleY]);

  return (
    <motion.span
      ref={lineRef}
      aria-hidden
      style={motionOk ? { scaleY } : undefined}
      className="pointer-events-none absolute -left-[1.5px] top-0 bottom-0 w-[2px] origin-top rounded-full bg-gradient-to-b from-accent via-accent to-accent-2"
    />
  );
}
