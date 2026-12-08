import type { Metadata } from 'next';
import DirectorDashboardPreview from '@/components/dashboard/DirectorDashboardPreview';

export const metadata: Metadata = {
  title: 'Maquette — Tableau de bord Directeur | UNIVIA',
  description:
    'Espace de démonstration isolé : espaces desktop-first par rôle, navigation conditionnée par forfait et données synthétiques.',
  robots: { index: false, follow: false },
};

export default function DemoDirectorDashboardPage() {
  return <DirectorDashboardPreview />;
}
