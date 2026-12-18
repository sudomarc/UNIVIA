import type { Metadata } from "next";
import CandidatePortal from "@/components/admissions/CandidatePortal";

export const metadata: Metadata = {
  title: "Candidature",
  description: "Formations ouvertes et suivi de candidature.",
  robots: { index: false, follow: false },
};

export default function CandidatePortalPage() {
  return <CandidatePortal />;
}
