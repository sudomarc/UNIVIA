import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/next";
import DesktopUpdateNotice from "@/components/desktop/DesktopUpdateNotice";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import "./globals.css";

const siteUrl = "https://univiaschool.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "UNIVIA — Gestion scolaire",
    template: "%s | UNIVIA",
  },
  description:
    "UNIVIA aide les établissements à organiser la vie scolaire, suivre les présences et gérer leurs opérations.",
  applicationName: "UNIVIA",
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/apple-icon.png", sizes: "512x512", type: "image/png" }],
  },
  openGraph: {
    title: "UNIVIA — Gestion scolaire",
    description:
      "UNIVIA aide les établissements à organiser la vie scolaire, suivre les présences et gérer leurs opérations.",
    siteName: "UNIVIA",
    locale: "fr_GN",
    type: "website",
    images: [{ url: "/brand/univia-logo-512.png", width: 512, height: 512, alt: "Logo UNIVIA" }],
  },
  twitter: {
    card: "summary",
    title: "UNIVIA — Gestion scolaire",
    images: ["/brand/univia-logo-512.png"],
  },
  robots: {
    index: false,
    follow: false,
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // data-theme est posé avant le premier paint par le script
    // anti-flash ci-dessous (guide Next.js preventing-flash) : le
    // serveur rend Clair, le script corrige selon le choix persisté
    // sans rendre le site dynamique. suppressHydrationWarning couvre
    // exactement cet attribut.
    <html lang="fr" data-theme="clair" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        {children}
        <DesktopUpdateNotice />
        <Analytics />
      </body>
    </html>
  );
}
