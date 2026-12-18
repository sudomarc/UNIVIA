import StudentPortal from "@/components/schools/StudentPortal";

export const metadata = { title: "Mon dossier étudiant — UNIVIA" };

/**
 * Portail Étudiant (#203) : page mobile du dossier personnel.
 * L'étudiant n'a pas de rôle d'établissement : l'identité est résolue
 * côté serveur par le lien compte ↔ étudiant de l'API tenant, jamais
 * par un identifiant d'URL. Aucune entrée de navigation d'établissement.
 */
export default async function StudentPortalPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <StudentPortal slug={slug} />;
}
