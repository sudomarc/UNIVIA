import ParentSpace from "@/components/schools/ParentSpace";
export const metadata = { title: "Espace parents — UNIVIA" };
export default async function ParentSpacePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <ParentSpace slug={slug} />;
}
