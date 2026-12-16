import type { Metadata } from "next";
import Demo1Workspace from "@/components/demo/Demo1Workspace";

export const metadata: Metadata = {
  title: "Demo 1 — UNIVIA",
  description: "Environnement fictif UNIVIA : élèves, classes, cours, profils simulés et cartes QR de démonstration.",
  robots: { index: false, follow: false },
};

export default function Demo1Page() {
  return <Demo1Workspace />;
}
