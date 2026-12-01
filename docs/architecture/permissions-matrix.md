# Matrice des permissions serveur UNIVIA

**Version :** 1.0 — 29 novembre 2026
**Statut :** capacités générales observées dans le code ; permissions CRUD fines et exceptions métier encore à valider.

## Invariants d'identité et de contexte

1. Un compte scolaire possède au plus un `school_memberships` ; il doit être actif.
2. Le tenant courant est résolu depuis l'identité authentifiée et le membership actif. Le slug d'URL ne prouve pas l'appartenance.
3. `dev` est un rôle plateforme, jamais un `SchoolRole` ni un membership scolaire.
4. Les routes plateforme sont réservées à `requirePlatformDev` et n'ouvrent pas les données scolaires.
5. Le bypass RLS général de `private.is_platform_admin()` est désactivé par la migration dédiée.
6. `service_role` contourne RLS ; son usage reste côté serveur et ne remplace jamais l'autorisation métier.
7. Les entitlements d'un tenant sont distincts des permissions individuelles.

## Capacités coarse-grained actuellement codées

| Rôle | school_read | academic_write | finance_read | finance_write | teacher_workspace | Accès plateforme |
|---|---:|---:|---:|---:|---:|---|
| `dev` | Non | Non | Non | Non | Non | Oui, API plateforme dédiée |
| `director` | Oui* | Oui* | Oui* | Oui* | Non | Non |
| `admin` | Oui* | Oui* | Oui* | Oui* | Non | Non |
| `accountant` | Oui* | Non | Oui* | Oui* | Non | Non |
| `registrar` | Oui* | Oui* | Non | Non | Non | Non |
| `teacher` | Oui* | Non | Non | Non | Oui* | Non |

`*` Les capacités sont des regroupements, pas des autorisations universelles sur toutes les tables et tous les verbes. Les routes peuvent imposer une affectation à un cours, une classe, une période ou un état particulier ; RLS restreint les lignes et colonnes.

## Ressources et actions

| Ressource / action générale | Director | Admin | Accountant | Registrar | Teacher | DEV plateforme |
|---|---|---|---|---|---|---|
| Métadonnées plateforme : écoles, comptes plateforme, configuration | Non | Non | Non | Non | Non | Oui, API plateforme |
| Données académiques | Selon permission et RLS | Selon délégation et RLS | Non par défaut | Opérations scolarité | Lecture et présence affectées | Non |
| Dossier étudiant | Selon besoin et RLS | Selon délégation et RLS | Non | Opérations scolarité | Données minimales des groupes affectés | Non |
| Frais et grilles de frais | Selon RLS | Selon RLS | Consultation selon endpoint | Gestion métier prévue | Non | Non |
| Paiements et règlements | `finance_*` | `finance_*` | `finance_*` | Non via capability ; statut minimal non spécifié | Non | Non |
| Dépenses | `finance_*` | `finance_*` | `finance_*` | Non | Non | Non |
| Présences et QR | Selon permission, cours et RLS | Selon permission et RLS | Non | Saisie/contrôle selon RLS | Cours attribués uniquement | Non |
| Gestion des memberships scolaires | Selon API et délégation | Selon API et délégation | Non | Non | Non | Pas via tenant ; provisionnement plateforme distinct |
| Journal d'audit plateforme | Non | Non | Non | Non | Non | Oui, API d'audit dédiée |

Les mentions « selon RLS » indiquent que des contrôles existent dans les migrations versionnées ; elles ne signifient pas que toutes les opérations de création, modification, suppression, publication, validation ou annulation sont équivalentes.

## Contrats d'autorisation

- `resolveSignedInAccount` vérifie le JWT et résout le rôle plateforme ou le membership scolaire ; un membership suspendu ou absent est refusé une fois la table installée.
- `resolveSchoolAccess` exige un rôle scolaire connu et l'égalité entre le slug demandé et celui du membership.
- `roleCanAccess` contient la matrice coarse-grained ; `isSchoolRole` exclut les rôles plateforme.
- `requireAdmin` reste réservé aux anciennes routes scolaires non migrées et accepte `director`/`admin` avec membership actif. Le fallback legacy n'est permis que si la table membership n'existe réellement pas.
- `requirePlatformDev` protège les API plateforme à privilèges élevés ; il ne donne aucun accès tenant.
- Les routes `/api/schools/{slug}/...` doivent résoudre le tenant, tester la permission/action et filtrer les requêtes par `school_id`.
- Les routes `/api/platform/...` et les endpoints plateforme dédiés peuvent utiliser `service_role` côté serveur uniquement après le garde DEV ; les écritures doivent être auditées.

## Décisions encore ouvertes — ne pas les inventer

1. Différencier précisément les pouvoirs `director` et `admin` : validation, invitations, auto-attribution, déclassement et suppression.
2. Séparer les actions financières : lire, initier, enregistrer, approuver, annuler, rembourser, rapprocher et exporter.
3. Définir la vue minimale de situation de paiement de Scolarité sans exposition de montant, reçu ou détail comptable non nécessaire.
4. Définir publication et correction des notes, délibérations et accès enseignants au-delà des cours attribués.
5. Spécifier autorisations d'exports, audit scolaire, QR, scanner, mobile et traitements différés.
6. Retirer ou aligner les anciennes routes `/api/scolarite/reglement` et `/api/comptabilite/*`. La différence actuelle `requireAdmin` vs `finance_write` n'est pas élargie par cette correction.
7. Définir un workflow de support plateforme avec justification, scope tenant/ressource, durée, approbation, audit et révocation. Aucun accès transversal n'est actif par défaut.
8. Appliquer les entitlements #208/#209 aux pages, API, exports, mobile et tâches.

## Tests exigés

Chaque action sensible doit posséder un test autorisé et refusé par rôle. Les tests multi-tenant doivent utiliser au moins deux tenants synthétiques A/B et essayer lecture, création, mise à jour, suppression, export, références croisées, Storage et changement de slug/ID. La CI utilise fixtures ou mocks ; aucune donnée Auth, scolaire ou financière fictive ne doit être créée sur Production.

Les scripts `supabase/tests/platform_role_tenant_isolation.sql` et `supabase/tests/public_table_privileges.sql` sont des assertions en lecture seule, à exécuter uniquement après confirmation des migrations prérequises. Leur présence ne prouve pas leur exécution sur Production.