import type { Metadata } from 'next';
import DirectorDashboardPreview from '@/components/dashboard/DirectorDashboardPreview';

export const metadata: Metadata = {
  title: 'Maquette multi-profils — UNIVIA',
  description:
    'Maquette multi-profils desktop-first : espaces par rôle, navigation conditionnée par forfait et données synthétiques.',
  robots: { index: false, follow: false },
};

export default function DemoDirectorDashboardPage() {
  return <DirectorDashboardPreview />;
}
