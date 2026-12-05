# Matrice des permissions serveur UNIVIA

**Version :** 1.1 — 2 décembre 2026
**Statut :** matrice cible observée dans le code ; conformité Production non acquise ; permissions CRUD fines et exceptions métier encore à valider.

## Invariants d'identité et de contexte

1. Un compte scolaire possède au plus un `school_memberships` ; il doit être actif.
2. Le tenant courant est résolu depuis l'identité authentifiée et le membership actif. Le slug d'URL ne prouve pas l'appartenance.
3. `dev` est un rôle plateforme, jamais un `SchoolRole` ni un membership scolaire.
4. Les routes plateforme sont réservées à `requirePlatformDev` et n'ouvrent pas les données scolaires.
5. Le code contient deux migrations qui suppriment le bypass plateforme : `20261130011800_block_platform_dev_tenant_rls_bypass.sql` désactive `private.is_platform_admin()` et `20261221000000_remove_platform_dev_bypass_from_tenant_policies.sql` retire la branche bypass de **chaque** policy publique ou storage, supprime la policy `platform admins manage applications`, révoque l'`EXECUTE` de la fonction et durcit la vue `v_school_settings_resolved`. Aucune des deux n'est enregistrée dans l'historique Supabase Production consulté, où **25 policies** contiennent encore la branche bypass et où la fonction renvoie toujours `true` pour un compte `dev` actif.
6. `service_role` contourne RLS ; son usage reste côté serveur et ne remplace jamais l'autorisation métier.
7. Les entitlements d'un tenant sont distincts des permissions individuelles.

## Capacités coarse-grained actuellement codées

| Rôle | school_read | academic_read | academic_write | finance_read | finance_write | student_finance_read | teacher_workspace | admissions_read | admissions_write | Accès plateforme |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `dev` | Non | Non | Non | Non | Non | Non | Non | Non | Non | Oui, API plateforme dédiée |
| `director` | Oui* | Oui* | Oui* | Oui* | Non | Non | Non | Oui* | Oui* | Non |
| `admin` | Oui* | Oui* | Oui* | Oui* | Non | Non | Non | Oui* | Oui* | Non |
| `accountant` | Oui* | Non | Non | Oui* | Oui* | Oui* | Non | Non | Non | Non |
| `registrar` | Oui* | Oui* | Oui* | Non | Non | Non | Non | Non | Non | Non |
| `teacher` | Oui* | Non | Non | Non | Non | Non | Oui* | Non | Non | Non |
| `admissions` | Oui* | Non | Non | Non | Non | Non | Non | Oui* | Oui* | Non |

`finance_read` expose uniquement les indicateurs financiers agrégés nécessaires au pilotage et aux rapports. `student_finance_read` protège les comptes financiers individuels et leurs détails ; seule la Comptabilité en dispose. `finance_write` autorise les écritures opérationnelles de paiement et de dépense ; seule la Comptabilité en dispose dans cette matrice. `admissions_read` et `admissions_write` sont séparées des capacités académiques : `admissions` peut instruire les dossiers et mettre à jour les notes internes, mais seul `director` peut accepter ou refuser une candidature.

`*` Les capacités sont des regroupements, pas des autorisations universelles sur toutes les tables et tous les verbes. Les routes peuvent imposer une affectation à un cours, une classe, une période ou un état particulier ; RLS restreint les lignes et colonnes.

## Ressources et actions

| Ressource / action générale | Director | Admin | Accountant | Registrar | Teacher | DEV plateforme |
|---|---|---|---|---|---|---|
| Métadonnées plateforme : écoles, comptes plateforme, configuration | Non | Non | Non | Non | Non | Oui, API plateforme |
| Données académiques | Selon permission et RLS | Selon délégation et RLS | Non par défaut | Opérations scolarité | Lecture et présence affectées | Non |
| Dossier étudiant | Selon besoin et RLS | Selon délégation et RLS | Non | Opérations scolarité | Données minimales des groupes affectés | Non |
| Frais et grilles de frais | Selon RLS | Selon RLS | Consultation selon endpoint | Gestion métier prévue | Non | Non |
| Indicateurs financiers agrégés | `finance_read` | `finance_read` | `finance_read` | Non | Non | Non |
| Comptes financiers individuels et détail des paiements par étudiant | Non | Non | `student_finance_read` | Non | Non | Non |
| Enregistrement des paiements et des dépenses | Non | Non | `finance_write` | Non | Non | Non |
| Candidatures, pièces et historique Admissions | Décision finale et instruction | Instruction, sans décision finale | Non | Non | Non | Non |
| Présences et QR | Selon permission, cours et RLS | Selon permission et RLS | Non | Saisie/contrôle selon RLS | Cours attribués uniquement | Non |
| Gestion des memberships scolaires | Selon API et délégation | Selon API et délégation | Non | Non | Non | Pas via tenant ; provisionnement plateforme distinct |
| Journal d'audit plateforme | Non | Non | Non | Non | Non | Oui, API d'audit dédiée |

Les mentions « selon RLS » indiquent que des contrôles existent dans les migrations versionnées ; elles ne signifient pas que toutes les opérations de création, modification, suppression, publication, validation ou annulation sont équivalentes.

## Contrats d'autorisation

- `resolveSignedInAccount` vérifie le JWT et résout le rôle plateforme ou le membership scolaire ; un membership suspendu ou absent est refusé une fois la table installée.
- `resolveSchoolAccess` exige un rôle scolaire connu et l'égalité entre le slug demandé et celui du membership.
- `roleCanAccess` contient la matrice coarse-grained ; `academic_read` / `academic_write` protègent les opérations académiques. `finance_read` limite les agrégats financiers, `student_finance_read` les comptes individuels et `finance_write` les écritures comptables ; `isSchoolRole` exclut les rôles plateforme.
- La migration `20261210000000_finance_accountant_only_rls.sql` remplace les policies RLS de lecture/écriture de `payments` et `expenses` par un contrôle `current_school_id()` + rôle `accountant`. Elle n'est pas appliquée à Production par cette PR.
- `requireAdmin` reste réservé aux routes historiques dont le contrat exige encore `director`/`admin` ; le fallback legacy n'est permis que si la table membership n'existe réellement pas. Les anciennes routes de compte financier détaillé (`/api/scolarite`, `/api/scolarite/reglements`, leurs exports et `/api/comptabilite/*`) utilisent maintenant `resolveLegacySchoolCapability` : `student_finance_read` pour les consultations/exportations détaillés et `finance_write` pour les écritures. Les routes historiques `/api/scolarite/frais` de consultation/création des grilles tarifaires restent sous `requireAdmin` et ne retournent pas le compte financier individuel.
- `requirePlatformDev` protège les API plateforme à privilèges élevés ; il ne donne aucun accès tenant.
- Les routes `/api/schools/{slug}/...` doivent résoudre le tenant, tester la permission/action et filtrer les requêtes par `school_id`.
- Les routes `/api/platform/...` et les endpoints plateforme dédiés peuvent utiliser `service_role` côté serveur uniquement après le garde DEV ; les écritures doivent être auditées.

## Décisions encore ouvertes — ne pas les inventer

1. Différencier précisément les pouvoirs `director` et `admin` : validation, invitations, auto-attribution, déclassement et suppression.
2. Séparer les actions financières : lire, initier, enregistrer, approuver, annuler, rembourser, rapprocher et exporter.
3. Définir la vue minimale de situation de paiement de Scolarité sans exposition de montant, reçu ou détail comptable non nécessaire.
4. Définir publication et correction des notes, délibérations et accès enseignants au-delà des cours attribués.
5. Spécifier autorisations d'exports, audit scolaire, QR, scanner, mobile et traitements différés.
6. Terminer l'alignement des anciennes routes de configuration `/api/scolarite/frais` et décider explicitement qui peut consulter/créer les grilles tarifaires. Les routes historiques de détail individuel, règlement et comptabilité sont désormais protégées par `student_finance_read` ou `finance_write` selon l'action.
7. Définir un workflow de support plateforme avec justification, scope tenant/ressource, durée, approbation, audit et révocation. Aucun accès transversal n'est actif par défaut.
8. Appliquer les entitlements #208/#209 aux pages, API, exports, mobile et tâches.


## Écart critique entre code et Production — 2 décembre 2026

La matrice ci-dessus décrit le comportement cible du code, pas les permissions effectives actuellement installées dans Supabase Production.

- Production : les policies `payments` et `expenses` autorisent encore `private.is_platform_admin()` et les rôles `director`, `admin`, `accountant`.
- Production : le rôle PostgreSQL `authenticated` possède encore des privilèges structurels `TRUNCATE`, `REFERENCES`, `TRIGGER` et `MAINTAIN` sur les tables financières.
- Les migrations `20261130010500`, `20261130011800` et `20261210000000` existent dans Git mais ne figurent pas dans l'historique distant consulté.
- PR #321, #322 et #323 ajoutent des tests d'intégration PostgreSQL 17 sur des bases synthétiques. Les CI #46906901061, #46907131487 et #46907698065 ont réussi ; ces résultats ne prouvent pas le déploiement Production.
- Aucun changement Production n'est autorisé par la seule présence d'une migration ou d'une PR. Les issues #130, #142, #304, #308 et #309 restent ouvertes jusqu'à revue, autorisation et vérification post-déploiement.

## Tests exigés

Chaque action sensible doit posséder un test autorisé et refusé par rôle. Les tests multi-tenant doivent utiliser au moins deux tenants synthétiques A/B et essayer lecture, création, mise à jour, suppression, export, références croisées, Storage et changement de slug/ID. La CI utilise fixtures ou mocks ; aucune donnée Auth, scolaire ou financière fictive ne doit être créée sur Production.

Les scripts `supabase/tests/platform_role_tenant_isolation.sql` et `supabase/tests/public_table_privileges.sql` sont des assertions en lecture seule, à exécuter uniquement après confirmation des migrations prérequises. Leur présence ne prouve pas leur exécution sur Production.