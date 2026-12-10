"use client";

import { useRef, type PointerEvent, type ReactNode } from "react";
import { motion, useMotionValue, useSpring } from "framer-motion";
import { useFinePointer, useMotionOk } from "@/hooks/use-motion-ok";

const PULL = 0.3;

/**
 * Wraps a button/link so it leans toward a mouse pointer hovering over it
 * and springs back on leave. Inert for touch and reduced motion.
 */
export function Magnetic({ children }: { children: ReactNode }) {
  const motionOk = useMotionOk();
  const fine = useFinePointer();
  const ref = useRef<HTMLSpanElement>(null);
  const x = useSpring(useMotionValue(0), { stiffness: 220, damping: 16, mass: 0.4 });
  const y = useSpring(useMotionValue(0), { stiffness: 220, damping: 16, mass: 0.4 });
  const enabled = motionOk && fine;

  const onMove = (event: PointerEvent<HTMLSpanElement>) => {
    const el = ref.current;
    if (!enabled || !el) return;
    const r = el.getBoundingClientRect();
    x.set((event.clientX - (r.left + r.width / 2)) * PULL);
    y.set((event.clientY - (r.top + r.height / 2)) * PULL);
  };

  const onLeave = () => {
    x.set(0);
    y.set(0);
  };

  return (
    <motion.span
      ref={ref}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      style={enabled ? { x, y } : undefined}
      className="inline-flex"
    >
      {children}
    </motion.span>
  );
}
