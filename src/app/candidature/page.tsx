import type { Metadata } from "next";
import CandidatePortal from "@/components/admissions/CandidatePortal";

export const metadata: Metadata = {
  title: "Candidature",
  description:
    "Consultez les formations ouvertes, déposez votre dossier de candidature et suivez chaque étape jusqu'à la décision institutionnelle.",
  robots: { index: false, follow: false },
};

export default function CandidatePortalPage() {
  return <CandidatePortal />;
}
