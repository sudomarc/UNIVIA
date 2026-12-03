import type { Metadata } from "next";
import { Suspense } from "react";
import PasswordClient from "./PasswordClient";

export const metadata: Metadata = {
  title: "Mot de passe candidat",
  robots: { index: false, follow: false },
};

export default function CandidatePasswordPage() {
  return (
    <Suspense fallback={null}>
      <PasswordClient />
    </Suspense>
  );
}
