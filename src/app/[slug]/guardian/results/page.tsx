import GuardianResults from "@/components/schools/GuardianResults";

export const metadata = { title: "Résultats publiés — UNIVIA" };

export default async function GuardianResultsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <GuardianResults slug={slug} />;
}
