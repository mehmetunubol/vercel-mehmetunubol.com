import { RootDocument } from "@/components/root-document";
import { rootMetadata, rootViewport } from "@/lib/metadata";
import "../globals.css";

export const metadata = rootMetadata("tr");
export const viewport = rootViewport;

export default function TurkishRootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <RootDocument locale="tr">{children}</RootDocument>;
}
