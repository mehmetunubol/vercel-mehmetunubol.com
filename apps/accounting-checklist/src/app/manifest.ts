import type { MetadataRoute } from "next";

// Makes the app installable ("Add to Home Screen"): it opens full-screen
// on /dashboard with its own icon, like a native app. No service worker —
// the app needs live Drive data anyway, and iOS doesn't require one.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Accounting Checklist",
    short_name: "Checklist",
    description: "Personal monthly bookkeeping checklist.",
    id: "/dashboard",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#09090b",
    theme_color: "#09090b",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
