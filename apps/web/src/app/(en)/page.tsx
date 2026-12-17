import type { Metadata } from "next";
import { HomePage } from "@/components/home-page";
import { homeAlternates } from "@/lib/metadata";

export const metadata: Metadata = { alternates: homeAlternates("en") };

export default function Home() {
  return <HomePage locale="en" />;
}
