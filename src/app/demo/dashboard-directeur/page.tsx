import type { Metadata } from 'next';
import DirectorDashboard from '@/components/dashboard/DirectorDashboard';

export const metadata: Metadata = {
  title: 'Maquette — Tableau de bord Directeur | UNIVIA',
  description:
    'Espace de démonstration isolé : maquette UX/UI du dashboard Directeur (desktop et mobile). Données de démonstration uniquement.',
  robots: { index: false, follow: false },
};

export default function DemoDirectorDashboardPage() {
  return <DirectorDashboard />;
}
