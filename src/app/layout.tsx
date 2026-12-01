import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/next";
import { PUBLIC_SITE_URL } from "@/lib/public-site";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(PUBLIC_SITE_URL),
  title: {
    default: "UNIVIA — Gestion scolaire",
    template: "%s | UNIVIA",
  },
  description:
    "UNIVIA aide les établissements à organiser la vie scolaire, suivre les présences et gérer leurs opérations.",
  applicationName: "UNIVIA",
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
    <html lang="fr">
      <body>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
