import styles from "./Security.module.css";

const securityFeatures = [
  {
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <rect x="2" y="3" width="20" height="14" rx="2" />
        <path d="M16 21h-8a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2z" />
        <line x1="8" y1="7" x2="16" y2="7" />
        <line x1="12" y1="17" x2="12.01" y2="17" />
      </svg>
    ),
    title: "Authentification robuste",
    description:
      "Connexion par email/mot de passe avec session cookie httpOnly, same-origin, Secure. Protection CSRF. Pas de jeton dans le localStorage. Déconnexion côté serveur effective.",
  },
  {
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      </svg>
    ),
    title: "Gestion des autorisations (RBAC)",
    description:
      "Registre actif `app_user_roles` avec rôles `admin` et `dev`. Middleware vérifie Auth puis registre. Routes DEV refusées aux ADMIN. Synchronisation `app_metadata.role` pour contrôle de connexion.",
  },
  {
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
      </svg>
    ),
    title: "Validation serveur systématique",
    description:
      "Chaque scan QR est validé côté serveur : vérification du code, du cours actif, anti-doublon. Le client ne décide jamais seul. Réponse explicite : ok, doublon, cours ambigu, invalide, erreur.",
  },
  {
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        <path d="M9 12l2 2 4-4" />
      </svg>
    ),
    title: "Politiques RLS (Row Level Security)",
    description:
      "PostgreSQL avec RLS activé sur toutes les tables. Policies admin-only pour les opérations d'écriture. Données démo isolées (`is_demo`). Aucun droit `anon`. Privilèges `authenticated` cohérents sur tout le schéma.",
  },
  {
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        <path d="M12 22v-4" />
        <path d="M7 10l5 5 5-5" />
      </svg>
    ),
    title: "Protection des données scolaires",
    description:
      "Minimisation des données collectées (pas de photos élèves). QR code non prévisible (identifiant unique). Solde et statuts financiers dérivés, jamais stockés. Journal d'audit append-only pour les changements académiques.",
  },
  {
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <circle cx="12" cy="12" r="10" />
        <path d="M12 6v6l4 2" />
      </svg>
    ),
    title: "Séparation des environnements",
    description:
      "Clés `service_role` Supabase uniquement côté serveur (jamais `NEXT_PUBLIC_*` ni `EXPO_PUBLIC_*`). Variables d'environnement distinctes dev/staging/prod. Migration DB contrôlée, revue humaine obligatoire avant déploiement.",
  },
];

export default function Security() {
  return (
    <section id="securite" className={styles.section} aria-labelledby="security-title">
      <div className={styles.container}>
        <header className={styles.header}>
          <div className={styles.headerIcon} aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="2" y="3" width="20" height="14" rx="2" />
              <path d="M16 21h-8a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2z" />
              <line x1="8" y1="7" x2="16" y2="7" />
            </svg>
          </div>
          <p className={styles.eyebrow}>Sécurité</p>
          <h2 id="security-title" className={styles.title}>
            Protection des données et des accès
          </h2>
          <p className={styles.subtitle}>
            Architecture zéro confiance : validation serveur, politiques de base de données,
            séparation stricte des secrets, auditabilité complète.
          </p>
        </header>

        <div className={styles.grid} role="list">
          {securityFeatures.map((feature, index) => (
            <article key={index} className={styles.card} role="listitem">
              <div className={styles.iconWrapper} aria-hidden="true">
                {feature.icon}
              </div>
              <h3 className={styles.cardTitle}>{feature.title}</h3>
              <p className={styles.cardDescription}>{feature.description}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}