import type { Metadata } from "next";
import { HomePage } from "@/components/home-page";
import { homeAlternates } from "@/lib/metadata";

export const metadata: Metadata = { alternates: homeAlternates("tr") };

export default function TurkishHome() {
  return <HomePage locale="tr" />;
}
