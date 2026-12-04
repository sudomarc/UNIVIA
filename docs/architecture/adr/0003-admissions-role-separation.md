# ADR-0003 — Séparer Admissions et Scolarité

- **Statut :** accepté pour l'implémentation ; autorité métier à confirmer par chaque établissement
- **Date :** 2026-12-03
- **Portée :** memberships scolaires, candidatures, API, interface et policies RLS
- **Issue :** #319

## Contexte

Le rôle `registrar` donne accès aux opérations académiques. Le réutiliser pour instruire les candidatures confondrait les opérations préalables à l'inscription avec la gestion des dossiers étudiants. L'ADR-0002 interdit l'ajout arbitraire de rôles métier ; cette décision définit une exception explicite et limitée.

## Décisions

1. `admissions` est un rôle scolaire fixe porté par un membership actif et unique. `dev` reste un rôle plateforme distinct ; les comptes candidats restent des identités séparées.
2. `admissions` reçoit `admissions_read` et `admissions_write`, sans `academic_read`, `academic_write`, capacité financière ni accès à l'espace enseignant.
3. Le rôle `registrar` conserve ses capacités académiques, mais perd l'accès aux candidatures, aux pièces et à l'historique Admissions.
4. `director`, `admin` et `admissions` peuvent lire les dossiers et consigner les notes internes. Les rôles `admin` et `admissions` peuvent instruire les dossiers, mais l'acceptation et le refus sont réservés à `director`, contrôlés par l'API et par un trigger PostgreSQL.
5. Seuls `director` et `admin` configurent les programmes d'admission. Le rôle `admissions` peut les consulter dans son tenant pour traiter les dossiers.
6. La séparation des permissions ne vaut pas validation d'un entitlement commercial. L'activation éventuelle du module reste un contrôle serveur indépendant.
7. Une décision d'admission ne crée pas automatiquement un étudiant et ne réalise aucune inscription administrative ou pédagogique.

## Conséquences

- La contrainte `school_memberships.role`, les capacités TypeScript, la navigation et les handlers Admissions doivent rester alignés.
- Les tests synthétiques doivent couvrir les rôles Admissions, Scolarité, Administrateur et Direction, les frontières de tenant, les documents et la décision finale.
- Toute migration RLS requiert une revue humaine avant merge. Aucune migration ni donnée de test n'est appliquée à Supabase Production par cette décision.
- L'autorité institutionnelle peut confirmer ou modifier les règles de décision avant la mise en service.
