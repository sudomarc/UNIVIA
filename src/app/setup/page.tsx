import type { Metadata } from "next";
import SetupClient from "./SetupClient";

export const metadata: Metadata = {
  title: "Première configuration",
  description: "Configuration sécurisée de l'espace UNIVIA de votre établissement.",
  robots: { index: false, follow: false },
};

export default function SetupPage() {
  return <SetupClient />;
}
