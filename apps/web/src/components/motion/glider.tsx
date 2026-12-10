"use client";

import { useEffect, useRef } from "react";
import { useMotionOk } from "@/hooks/use-motion-ok";

/**
 * A heading's full stop. Rendered as a solid amber dot by default (no JS,
 * reduced motion). While <Glider> runs it turns into a hollow ring, and the
 * one live dot glides from stop to stop as the page scrolls.
 */
export function Stop() {
  return <span data-stop aria-hidden className="stop" />;
}

const FLIGHT_MS = 900;
const FOLLOW = 0.35; // per-frame catch-up while parked on a stop
const TRAIL = 6; // ghost dots behind the signal while it flies
const TRIGGER_LINE = 0.62; // a stop becomes the target once above this share of the viewport

interface Point {
  x: number;
  y: number;
  size: number;
}

function centerOf(el: HTMLElement): Point {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, size: r.width };
}

function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/**
 * The site's signature motion: one glowing "signal" that sits on the full
 * stop of whichever section heading you have reached, and arcs to the next
 * one when you scroll into it, leaving a short fading trail. It reads every
 * `[data-stop]` on the page, so adding a <Stop /> to a heading is all a new
 * section needs. The rAF loop only runs while something is moving.
 */
export function Glider() {
  const motionOk = useMotionOk();
  const dotRef = useRef<HTMLSpanElement>(null);
  const trailRef = useRef<HTMLSpanElement[]>([]);

  useEffect(() => {
    const dot = dotRef.current;
    if (!motionOk || !dot) return;

    const stops = Array.from(document.querySelectorAll<HTMLElement>("[data-stop]"));
    const first = stops[0];
    if (!first) return;
    document.documentElement.classList.add("glide-on");

    let target: HTMLElement = first;
    let pos: Point = centerOf(target);
    let flight: { from: Point; bend: number; start: number } | null = null;
    const history: Point[] = [];
    let raf = 0;
    let idleFrames = 0;

    const pickTarget = () => {
      const line = window.innerHeight * TRIGGER_LINE;
      let next: HTMLElement = first;
      for (const stop of stops) {
        if (stop.getBoundingClientRect().top < line) next = stop;
      }
      return next;
    };

    const paint = () => {
      dot.style.transform = `translate3d(${pos.x - pos.size / 2}px, ${pos.y - pos.size / 2}px, 0)`;
      dot.style.width = dot.style.height = `${pos.size}px`;
      history.unshift({ ...pos });
      history.length = Math.min(history.length, TRAIL * 2);
      trailRef.current.forEach((ghost, i) => {
        const p = history[(i + 1) * 2];
        if (!p || !flight) {
          ghost.style.opacity = "0";
          return;
        }
        const size = p.size * (1 - (i + 1) / (TRAIL + 2));
        ghost.style.width = ghost.style.height = `${size}px`;
        ghost.style.transform = `translate3d(${p.x - size / 2}px, ${p.y - size / 2}px, 0)`;
        ghost.style.opacity = String(0.45 * (1 - i / TRAIL));
      });
    };

    const tick = (now: number) => {
      const next = pickTarget();
      if (next !== target) {
        target = next;
        // Bend the path sideways, alternating direction, so it reads as a glide, not a slide.
        flight = { from: { ...pos }, bend: stops.indexOf(next) % 2 ? -1 : 1, start: now };
      }

      const goal = centerOf(target);
      if (flight) {
        const t = Math.min(1, (now - flight.start) / FLIGHT_MS);
        const e = easeInOut(t);
        const dx = goal.x - flight.from.x;
        const dy = goal.y - flight.from.y;
        const span = Math.hypot(dx, dy);
        // Quadratic Bézier with the control point pushed off the straight line.
        const cx = (flight.from.x + goal.x) / 2 + (-dy / (span || 1)) * span * 0.28 * flight.bend;
        const cy = (flight.from.y + goal.y) / 2 + (dx / (span || 1)) * span * 0.28 * flight.bend;
        const u = 1 - e;
        pos = {
          x: u * u * flight.from.x + 2 * u * e * cx + e * e * goal.x,
          y: u * u * flight.from.y + 2 * u * e * cy + e * e * goal.y,
          size: flight.from.size + (goal.size - flight.from.size) * e,
        };
        if (t >= 1) flight = null;
        idleFrames = 0;
      } else {
        const moved =
          Math.abs(goal.x - pos.x) + Math.abs(goal.y - pos.y) + Math.abs(goal.size - pos.size);
        pos = {
          x: pos.x + (goal.x - pos.x) * FOLLOW,
          y: pos.y + (goal.y - pos.y) * FOLLOW,
          size: pos.size + (goal.size - pos.size) * FOLLOW,
        };
        idleFrames = moved < 0.2 ? idleFrames + 1 : 0;
      }

      paint();
      raf = idleFrames > 10 ? 0 : requestAnimationFrame(tick);
    };

    const wake = () => {
      idleFrames = 0;
      if (!raf) raf = requestAnimationFrame(tick);
    };

    target = pickTarget();
    pos = centerOf(target);
    paint();
    dot.style.opacity = "1";
    window.addEventListener("scroll", wake, { passive: true });
    window.addEventListener("resize", wake);
    // Content above a stop can change height (hover-expanded cards, fonts), so check now and then.
    const resizeObserver = new ResizeObserver(wake);
    resizeObserver.observe(document.body);
    wake();

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", wake);
      window.removeEventListener("resize", wake);
      resizeObserver.disconnect();
      document.documentElement.classList.remove("glide-on");
    };
  }, [motionOk]);

  if (!motionOk) return null;

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-30 overflow-hidden">
      {Array.from({ length: TRAIL }, (_, i) => (
        <span
          key={i}
          ref={(el) => {
            if (el) trailRef.current[i] = el;
          }}
          className="glider-trail"
        />
      ))}
      <span ref={dotRef} className="glider" />
    </div>
  );
}
