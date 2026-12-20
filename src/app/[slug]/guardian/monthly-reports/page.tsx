import GuardianMonthlyReports from "@/components/schools/GuardianMonthlyReports";

export const metadata = {
  title: "Rapport mensuel de présence — UNIVIA",
};

/**
 * Portail parent/tuteur (#578) : page dormant, lien direct de la
 * notification. L'identité de l'étudiant n'est jamais prise dans l'URL ;
 * l'API résout les élèves depuis les liens actifs et consentis du parent.
 */
export default async function GuardianMonthlyReportsPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <GuardianMonthlyReports slug={slug} />;
}
