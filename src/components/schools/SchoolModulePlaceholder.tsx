import SchoolShell from "@/components/schools/SchoolShell";
import type { SchoolRole } from "@/lib/school-permissions";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { EmptyState } from "@/components/ui/EmptyState";

type Props = {
  schoolName: string;
  slug: string;
  role: SchoolRole;
  email: string | null;
  title: string;
  description: string;
};

export default function SchoolModulePlaceholder({
  schoolName,
  slug,
  role,
  email,
  title,
  description,
}: Props) {
  return (
    <SchoolShell schoolName={schoolName} slug={slug} role={role} email={email}>
      <div className={styles.page}>
        <header className={styles.pageHeader}>
          <div className={styles.pageIntro}>
            <h1 className={styles.title}>{title}</h1>
          </div>
          <span className={styles.pill}>Bientôt</span>
        </header>

        <section className={styles.panel} aria-label={title}>
          <EmptyState title="Bientôt disponible" description={description} />
        </section>
      </div>
    </SchoolShell>
  );
}
