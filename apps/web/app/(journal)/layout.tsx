import type { Metadata, Viewport } from "next";
import "@fontsource-variable/manrope";
import "@fontsource-variable/roboto-condensed";
import "../base.css";
import "@enix/ui/theme.css";
import { Pwa } from "../pwa";

export const metadata: Metadata = {
  title: "Enix Fit · Performance Intelligence",
  applicationName: "Enix Fit",
  icons: { apple: { url: "/icons/carbon-v1-apple-180.png", sizes: "180x180" } },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0e1013" },
    { media: "(prefers-color-scheme: light)", color: "#f3f5f6" },
  ],
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>
        {children}
        <Pwa />
      </body>
    </html>
  );
}
