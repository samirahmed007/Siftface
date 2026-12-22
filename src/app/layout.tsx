import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/inter";
import "./globals.css";
export const metadata: Metadata = {
  title: "Shiftface — Face Swap Studio",
  description: "Private image and video face swaps processed on your device.",
};
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
