
import Link from "next/link";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import styles from "@/components/platform/PlatformConsole.module.css";

export const metadata = { title: "Vue d’ensemble — Super Admin UNIVIA" };

type SchoolRow = {
  id: string;
  name: string;
  slug: string;
  status: string;
  is_demo: boolean;
  created_at: string;
};
type MembershipRow = {
  user_id: string;
  school_id: string;
  role: string;
  status: string;
};
type UserRow = {
  id: string;
  email?: string;
  user_metadata?: Record<string, unknown>;
};
type ActivityRow = {
  id: string;
  actor_role: string | null;
  action: string;
  entity_table: string;
  entity_id: string | null;
  created_at: string;
};

function actionLabel(action: string): string {
  const labels: Record<string, string> = {
    INSERT: "Création",
    UPDATE: "Modification",
    INVITE: "Invitation",
    ROLE_CHANGE: "Changement de rôle",
    PASSWORD_RESET: "Réinitialisation du mot de passe",
    ACCOUNT_DISABLE: "Suspension de compte",
    ACCOUNT_ENABLE: "Réactivation de compte",
  };
  return labels[action] ?? action;
}

function dateLabel(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date indisponible";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export default async function PlatformSchoolsPage() {
  const schools: SchoolRow[] = [];
  const memberships: MembershipRow[] = [];
  const users: UserRow[] = [];
  let events: ActivityRow[] = [];
  let dataError = false;

  try {
    const admin = createSupabaseAdmin();

    for (let page = 0; page < 20; page += 1) {
      const { data, error } = await admin.from("schools")
        .select("id,name,slug,status,is_demo,created_at")
        .order("id", { ascending: true })
        .range(page * 1000, page * 1000 + 999);
      if (error) { dataError = true; break; }
      const batch = (data ?? []) as SchoolRow[];
      schools.push(...batch);
      if (batch.length < 1000) break;
      if (page === 19) dataError = true;
    }

    if (!dataError) {
      for (let page = 0; page < 20; page += 1) {
        const { data, error } = await admin.from("school_memberships")
          .select("user_id,school_id,role,status")
          .order("id", { ascending: true })
          .range(page * 1000, page * 1000 + 999);
        if (error) { dataError = true; break; }
        const batch = (data ?? []) as MembershipRow[];
        memberships.push(...batch);
        if (batch.length < 1000) break;
        if (page === 19) dataError = true;
      }
    }

    if (!dataError) {
      for (let page = 1; page <= 20; page += 1) {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) { dataError = true; break; }
        const batch = (data.users ?? []) as UserRow[];
        users.push(...batch);
        if (batch.length < 1000) break;
        if (page === 20) dataError = true;
      }
    }

    if (!dataError) {
      const { data, error } = await admin.from("audit_logs")
        .select("id,actor_role,action,entity_table,entity_id,created_at")
        .order("created_at", { ascending: false })
        .limit(6);
      if (error) dataError = true;
      else events = (data ?? []) as ActivityRow[];
    }
  } catch {
    dataError = true;
  }

  const usersById = new Map(users.map((user) => [user.id, user]));
  const membershipsBySchool = new Map<string, MembershipRow[]>();
  for (const membership of memberships) {
    const current = membershipsBySchool.get(membership.school_id) ?? [];
    current.push(membership);
    membershipsBySchool.set(membership.school_id, current);
  }

  const sortedSchools = [...schools].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const latestSchools = sortedSchools.slice(0, 6);
  const activeSchools = schools.filter((school) => school.status === "active").length;
  const directors = memberships.filter((membership) => membership.role === "director").length;
  const suspendedAccounts = memberships.filter((membership) => membership.status === "suspended").length;

  return (
    <div className={styles.page}>
      <header className={styles.pageHeader}>
        <div>
          <p className={styles.eyebrow}>Administration centrale</p>
          <h1 className={styles.title}>Vue d’ensemble</h1>
          <p className={styles.lead}>État des établissements, des accès et des dernières opérations administratives.</p>
        </div>
        <div className={styles.actions}>
          <Link className={styles.buttonSecondary} href="/platform/accounts">Gérer les comptes</Link>
          <Link className={styles.button} href="/platform/establishments">Gérer les établissements</Link>
        </div>
      </header>

      {dataError ? (
        <div className={styles.error} role="alert">
          Les données de la plateforme n’ont pas pu être chargées intégralement. Les indicateurs sont masqués plutôt que remplacés par des valeurs estimées.
        </div>
      ) : null}

      <section className={styles.metrics} aria-label="Indicateurs de la plateforme">
        <article className={styles.metric}><div className={styles.metricLabel}>Établissements enregistrés</div><div className={styles.metricValue}>{dataError ? "—" : schools.length}</div><div className={styles.metricHint}>Tous statuts confondus</div></article>
        <article className={styles.metric}><div className={styles.metricLabel}>Établissements actifs</div><div className={styles.metricValue}>{dataError ? "—" : activeSchools}</div><div className={styles.metricHint}>Statut actif dans la base</div></article>
        <article className={styles.metric}><div className={styles.metricLabel}>Comptes directeurs</div><div className={styles.metricValue}>{dataError ? "—" : directors}</div><div className={styles.metricHint}>Tous statuts confondus</div></article>
        <article className={styles.metric}><div className={styles.metricLabel}>Utilisateurs enregistrés</div><div className={styles.metricValue}>{dataError ? "—" : users.length}</div><div className={styles.metricHint}>Identités présentes dans Supabase Auth</div></article>
        <article className={styles.metric}><div className={styles.metricLabel}>Accès suspendus</div><div className={styles.metricValue}>{dataError ? "—" : suspendedAccounts}</div><div className={styles.metricHint}>Adhésions d’établissement suspendues</div></article>
      </section>

      <section className={styles.panel} aria-labelledby="schools-title">
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle} id="schools-title">Établissements enregistrés</h2>
            <p className={styles.panelHint}>Vue rapide des établissements récemment ajoutés et de leur directeur.</p>
          </div>
          <Link className={styles.inlineLink} href="/platform/establishments">Voir tous les établissements</Link>
        </div>
        {dataError ? (
          <p className={styles.empty}>La liste des établissements est temporairement indisponible.</p>
        ) : latestSchools.length === 0 ? (
          <div className={styles.emptyState}>
            <h3 className={styles.emptyTitle}>Aucun établissement enregistré</h3>
            <p className={styles.emptyText}>Créez le premier établissement pour commencer à organiser les accès de la plateforme.</p>
            <Link className={styles.button} href="/platform/establishments">Créer un établissement</Link>
          </div>
        ) : (
          <div className={styles.schoolList}>
            {latestSchools.map((school) => {
              const schoolMemberships = membershipsBySchool.get(school.id) ?? [];
              const directorMembership = schoolMemberships.find((item) => item.role === "director" && item.status === "active")
                ?? schoolMemberships.find((item) => item.role === "director");
              const director = directorMembership ? usersById.get(directorMembership.user_id) : undefined;
              const directorName = typeof director?.user_metadata?.full_name === "string"
                ? director.user_metadata.full_name
                : director?.email ?? "Nom non renseigné";
              return (
                <div className={styles.schoolRow} key={school.id}>
                  <div><div className={styles.schoolName}>{school.name}</div><div className={styles.schoolSlug}>/{school.slug}{school.is_demo ? " · Démonstration" : ""}</div></div>
                  <div className={styles.director}>
                    {directorMembership ? directorName : "Aucun directeur rattaché"}
                    {directorMembership?.status === "suspended" ? " · Accès suspendu" : ""}
                  </div>
                  <span className={school.status === "active" ? styles.status + " " + styles.statusActive : styles.status + " " + styles.statusSuspended}>{school.status === "active" ? "Actif" : "Désactivé"}</span>
                  {school.status === "active" ? <Link className={styles.inlineLink} href={"/" + school.slug + "/dashboard"}>Ouvrir l’espace</Link> : <span className={styles.muted}>Espace désactivé</span>}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className={styles.panel} aria-labelledby="activity-title">
        <div className={styles.panelHeader}>
          <div><h2 className={styles.panelTitle} id="activity-title">Activité administrative récente</h2><p className={styles.panelHint}>Dernières opérations présentes dans le journal d’audit.</p></div>
          <Link className={styles.inlineLink} href="/platform/activity">Consulter le journal</Link>
        </div>
        {dataError ? <p className={styles.empty}>Le journal d’activité est temporairement indisponible.</p>
          : events.length === 0 ? <p className={styles.empty}>Aucune activité administrative enregistrée.</p>
          : <div className={styles.activityList}>{events.map((event) => (
            <div className={styles.activityRow} key={event.id}>
              <div className={styles.activityDate}>{dateLabel(event.created_at)}</div>
              <div className={styles.activityAction}>{actionLabel(event.action)}</div>
              <div className={styles.activityEntity}>{event.entity_table}{event.entity_id ? " · " + event.entity_id.slice(0, 8) : ""}</div>
              <div className={styles.activityActor}>{event.actor_role ?? "Rôle inconnu"}</div>
            </div>
          ))}</div>}
      </section>
    </div>
  );
}
