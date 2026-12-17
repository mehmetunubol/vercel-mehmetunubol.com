import { RootDocument } from "@/components/root-document";
import { rootMetadata, rootViewport } from "@/lib/metadata";
import "../globals.css";

export const metadata = rootMetadata("en");
export const viewport = rootViewport;

export default function EnglishRootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <RootDocument locale="en">{children}</RootDocument>;
}
