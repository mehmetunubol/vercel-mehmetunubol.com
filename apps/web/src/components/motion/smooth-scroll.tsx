"use client";

import { useEffect } from "react";
import Lenis from "lenis";
import "lenis/dist/lenis.css";
import { useMotionOk } from "@/hooks/use-motion-ok";

/**
 * Inertial wheel scrolling (Lenis) for the page that mounts it. Touch keeps
 * the platform's native scrolling (`syncTouch` off), reduced-motion visitors
 * keep plain scrolling, and in-page `#anchor` links glide too. Lenis drives
 * the real window scroll position, so IntersectionObserver / framer-motion
 * `useScroll` consumers keep working unchanged.
 */
export function SmoothScroll() {
  const motionOk = useMotionOk();

  useEffect(() => {
    if (!motionOk) return;
    const lenis = new Lenis({ autoRaf: true, lerp: 0.1, anchors: { offset: -96 } });
    return () => lenis.destroy();
  }, [motionOk]);

  return null;
}
