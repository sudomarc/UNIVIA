# Architecture produit — UNIVIA (refonte 2026-11)

## Vocabulaire métier et responsabilités

Le glossaire versionné est maintenu dans [`docs/GLOSSAIRE_METIER.md`](./GLOSSAIRE_METIER.md). Il distingue notamment la candidature, la décision d'admission, l'inscription administrative et l'inscription pédagogique, et sépare les responsabilités d'Admissions, de Scolarité, de la Direction et de la Comptabilité.

**Périmètre pilote validé :** les admissions sont traitées manuellement hors UNIVIA ; le workflow candidat complet reste hors du périmètre pilote. **État du dépôt au 8 décembre 2026 :** des routes et migrations de workflow Admissions (instruction, pièces, événements, notifications et conversion contrôlée) existent dans Git et disposent de tests PostgreSQL synthétiques. Cela ne prouve ni leur déploiement sur Supabase Production ni la disponibilité d'un parcours candidat complet en Production. La procédure manuelle du pilote reste donc la référence. Une fiche `students` ne prouve pas, à elle seule, une admission ou une inscription.

## Décisions d'architecture

Les contrats d'identité et d'autorisation sont consignés dans les [ADR UNIVIA](architecture/adr/README.md) :
- [ADR-0001 — identité scolaire et appartenance single](architecture/adr/0001-single-school-identity.md) ;
- [ADR-0002 — séparation rôles, permissions et entitlements](architecture/adr/0002-permissions-and-entitlements.md).

Une ADR acceptée formalise la cible ; elle ne prouve pas que toutes les routes, policies RLS ou interfaces la respectent déjà. Les écarts observés restent à traiter dans les issues d'implémentation correspondantes.



## Utilisateurs et tâches

### Agent de pointage (PWA mobile `public/scanner/`)

Le cadrage produit définit l'Agent de pointage comme un rôle d'établissement autonome et minimal, distinct de l'Administrateur et de l'Enseignant. Il doit uniquement scanner un QR dans une séance/cours explicitement autorisé et recevoir les informations minimales nécessaires à la vérification. Ce rôle n'est pas encore présent dans `SchoolRole` ni autorisé par les routes scanner tenant actuelles ; son implémentation sécurisée (affectation de cours/séance, API et RLS sans accès général aux dossiers étudiants) est suivie dans #398. Ne pas lui attribuer de droits par simple ajout au menu ou à une liste de rôles.

1. Connexion (email + mot de passe admin de la salle) → session cookie httpOnly same-origin.
2. Contexte de pointage : classe **et** cours du moment (choisis parmi les cours
   actifs réels du jour, Conakry) + salle optionnelle.
3. Scan → `POST /api/scan {code_qr, salle}` → réponse serveur → état métier affiché.
4. Saisie manuelle du code si carte endommagée/caméra HS.
5. Réglages : son, vibration. (La démo hors-ligne forcée et la réinitialisation
   disparaissent de l'interface de production.)
6. File hors ligne : pointages stockés en IndexedDB avec un id unique,
   affichés **EN ATTENTE** jusqu'à confirmation serveur ; synchronisation au
   retour du réseau ; un doublon renvoyé par le serveur est confirmé (pas une
   erreur bloquante).

### Direction (dashboard web `/dashboard`)
1. Vue générale du jour : planning réel (cours prévus), effectif, présences.
2. Vues Absences / Classes / Cours / Élèves + filtres date, classe, cours, élève.
3. Distinction : **présent** (scan serveur), **non pointé** (cours pas encore
   terminé), **absent** (cours terminé sans scan). Jamais « absent » pour un
   cours futur ou en cours.
4. Vue **Absences** : liste imprimable (élève × cours terminé sans scan) avec
   **export CSV** (filtres date / classe / cours) et **impression**
   (`window.print`, mise en page dédiée).
5. Vue **Élèves** : historique réel des scans (horodatage local Conakry).
   Le sélecteur **Cours** reste navigable grâce à `cours_disponibles` (tous les
   cours du jour de la classe, indépendamment du cours sélectionné).
6. Cartes : génération/impression des cartes QR depuis les élèves réels.
7. Vue **Scolarité** : frais par élève (attendu / réglé / solde / statut), filtre
   par classe et statut, export CSV + impression.
8. Vue **Comptabilité** : grand livre (recettes des frais + dépenses), solde et
   dépenses par catégorie, filtre par période, export CSV + impression.

### Élève (carte physique)
Identifiant scolaire, nom, classe, QR unique, identité visuelle école.
Aucune app élève. Le QR n'est pas une preuve d'identité : le serveur valide
code, cours actif, anti-doublon.

## Contrats API (inchangés sauf corrections listées)

- `POST /api/auth/login` / `POST /api/auth/logout` — session admin (cookies).
- `GET /api/dashboard?date&classe&cours&eleve` — données réelles du jour.
- `GET /api/dashboard/export?date&classe&cours` — CSV absences (cours terminés
  ou journée passée uniquement).
- `POST /api/scan {code_qr, salle?, cours?, preview?}` — le QR identifie
  l'élève et sa classe. Avec `preview: true`, le serveur renvoie les
  informations de la carte et le cours actif sans écrire de présence. Un cours
  actif unique est proposé ; si plusieurs cours sont actifs, le serveur renvoie
  `cours_ambigu` et les candidats pour un choix **après** le scan. L'application
  mobile envoie ensuite une requête normale pour confirmer le pointage.
  `cours` reste optionnel pour les portiques ou pour confirmer un candidat.
  Aucun cours n'est choisi arbitrairement.
- `GET /api/scan/context` — **nouveau** : classes, cours du jour avec heures et
  statut actif (source de l'écran de contexte). Auth admin requise.

### Services financiers (2026-11)

- `GET /api/scolarite?classe&statut` — frais par élève (attendu / réglé / solde /
  statut), résumé par classe et totaux. Statut ∈ regle | partiel | impaye | sans-frais.
- `GET /api/scolarite/export?classe&statut` — CSV des frais (une ligne par élève).
- `POST /api/scolarite/reglement {student_id, fee_id, montant_gnf, recu_le, note?}`
  — enregistre un règlement ; un doublon (même élève + frais + montant + date)
  est inséré puis signalé (`doublon: true`).
- `GET /api/comptabilite?from&to` — grand livre (recettes des frais + dépenses),
  solde et dépenses par catégorie.
- `GET /api/comptabilite/export?from&to` — CSV du grand livre.
- `POST /api/comptabilite/depense {libelle, categorie, montant_gnf, date_depense, note?}`
  — enregistre une dépense.

### Évolution de schéma (v2, 2026-11)

Ajout de trois colonnes à `classes` (système guinéen) : `niveau` (maternelle /
primaire / college / lycee / universite), `option` (section, série ou
parcours/année) et `departement` (département universitaire, référentiel
générique sans nom d'établissement). Colonnes nullables, contraintes de
vocabulaire, index `classes_niveau_idx`. Aucun impact sur `students`,
`courses`, `attendance`, la RLS ni les données élèves.

- Migration incrémentale (base existante) : `supabase/migrations/2026-11-15_classes_niveaux_option_departement.sql`
- Schéma complet (nouvelle base) : `supabase/schema.sql` (v2)

### Évolution de schéma (v2.1 / v2.2, 2026-11) — services financiers

- **v2.1 — frais de scolarité** : tables `fees` (frais attendu par classe) et
  `payments` (règlement reçu par élève). Montants GNF (entiers > 0) + dates
  uniquement ; aucune donnée de paiement sensible. Solde et statut **dérivés**
  (`src/lib/scolarite.ts`), jamais stockés.
  Migration : `supabase/migrations/2026-11-16_frais_scolarite.sql`.
- **v2.2 — comptabilité** : table `expenses` (dépenses : libellé, catégorie,
  montant GNF, date). Recettes = `payments`. Solde **dérivé**
  (`src/lib/comptabilite.ts`).
  Migration : `supabase/migrations/2026-11-16_depenses.sql`.
- RLS activé, policies admin-only et privilèges `authenticated` identiques au
  reste du schéma ; aucun droit `anon`.

Les contrats API et le comportement runtime restent inchangés (les requêtes
`select id, nom from classes` continuent de fonctionner).

## Hors ligne (PWA)

- IndexedDB `vc-queue-v1` : file persistante de pointages non confirmés
  (id unique, code, cours, heure locale, tentatives).
- Un pointage sans serveur = **EN ATTENTE** (jamais « confirmé »).
- Synchronisation : au retour du réseau + à l'ouverture ; réponse `doublon`
  → confirmé en doublon ; `ok` → confirmé ; autre erreur → reste en file.
- Service worker : coquille minimale mise en cache **individuellement**
  (`allSettled`) pour que l'installation réussisse même si un fichier échoue en
  réseau instable ; navigations réseau-d'abord, assets en
  *stale-while-revalidate*.

## Performance et connectivité faible (2026-11)

Optimisations pour un usage léger à Conakry (réseau 2G/3G intermittent) :

- **Scan sans librairie** : le scanner utilise d'abord le décodage natif
  `BarcodeDetector` (Chrome/Android) — **aucun script à télécharger**. La
  librairie `html5-qrcode` (≈ 360 Ko) n'est chargée **qu'en repli** (navigateur
  sans `BarcodeDetector`), à la demande et mise en cache ensuite.
- **Cache HTTP long** des assets statiques du scanner (`max-age=604800,
  stale-while-revalidate`) ; `index.html` et `service-worker.js` restent
  toujours revalidés pour livrer les mises à jour.
- **Dashboard** : les vues financières (Scolarité, Comptabilité) gardent leur
  réponse en mémoire (pas de re-téléchargement au changement d'onglet) et
  offrent un bouton **Réessayer** en cas d'échec réseau, sans recharger la page.
- **Synchronisation périodique du dashboard** : les données sont rechargées toutes
  les 45 secondes lorsque l'onglet est visible, ainsi qu'au retour au premier plan.
  Les caches Scolarité et Comptabilité sont invalidés à chaque cycle ; la vue
  financière ouverte recharge ses données. Il s'agit d'une actualisation périodique,
  pas d'un flux push instantané.
- **Scanner PWA** : lorsque l'écran de scan est actif et le réseau disponible, le
  contexte de pointage, les pointages en attente et le compteur sont revérifiés
  toutes les 45 secondes. La vérification reprend aussi au retour en ligne ou au
  premier plan. Si le cours n'est plus actif, l'agent doit sélectionner le contexte
  actuel avant de reprendre le scan.
- **Application mobile** : la file hors ligne est déjà synchronisée au maximum
  toutes les 45 secondes lorsque le serveur est joignable, puis au retour de
  l'application au premier plan.
- **QR des cartes** : réponse PNG cachée côté navigateur (`private, max-age=86400`)
  — le QR d'un code est déterministe, utile pour réimprimer une planche.
- Aucun fichier audio/image lourd : feedback sonore généré (WebAudio), polices
  système, icônes PNG < 7 Ko.


## UNIVIA 2.0 — gestion académique et rôles (2026-11)

### Routes supplémentaires

- `GET/POST /api/students` — recherche paginée et création d'étudiants.
- `PATCH/DELETE /api/students/:id` — modification partielle, archivage/réactivation ou suppression physique après confirmation.
- `POST /api/students/import` — import atomique d'un lot de 1 à 500 lignes déjà analysées (CSV/XLSX analysé côté navigateur).
- `GET/POST /api/courses` — consultation paginée, filtres et création.
- `PATCH/DELETE /api/courses/:id` — modification, archivage/réactivation ou suppression physique après confirmation.
- `GET/POST /api/teachers`, `PATCH /api/teachers/:id` — inscription, fiche, tarif horaire et archivage d'un enseignant.
- `GET/POST /api/teachers/:id/activities`, `PATCH /api/teachers/activities/:id` — historique des heures réellement enseignées et validation par l'administration.
- `GET/POST /api/teachers/payroll?month=YYYY-MM` — calcul sur les seules activités validées ; finalisation possible après la clôture du mois.
- `GET/POST /api/attendance` — historique paginé et saisie manuelle.
- `PATCH /api/attendance/:id` — correction avec statut et justification obligatoires.
- `GET /api/activity` — flux d'activité minimal, autorisé aux comptes opérationnels.
- `GET/POST /api/admin/users`, `PATCH /api/admin/users/:id`, `POST /api/admin/users/:id/reset` — opérations DEV sur les comptes.
- `GET /api/admin/audit` — journal complet et filtres, DEV uniquement.
- `GET /api/auth/session`, `POST /api/auth/password` — rôle courant et changement sécurisé du mot de passe.
- `GET /api/dashboard?demo=1` — jeu de test explicite, DEV uniquement.

### Modèle additionnel

La migration `supabase/migrations/20261128221000_teacher_management.sql` ajoute les fiches enseignants, la relation enseignant-cours, les activités enseignées avec statut de validation, et les relevés de salaire mensuels immuables. La paie est calculée en GNF à partir des activités validées (heures × tarif horaire) ; elle n'est pas déduite des présences des élèves ni du seul emploi du temps. La clôture d'une paie conserve un instantané par enseignant et bloque ensuite les modifications d'activités du mois.

La migration `supabase/migrations/20261124190000_academic_management_dev_roles.sql` ajoute les champs `prenom`, `email`, `telephone`, `archived_at`, `is_demo`, `created_at` et `updated_at` aux étudiants, `enseignant`, `archived_at`, `is_demo` et les horodatages aux cours/classes, ainsi que `statut`, `source`, `motif`, `updated_by` et `updated_at` aux présences. Les champs supplémentaires sont additifs et n'effacent pas les enregistrements préexistants.

### Autorisations

- Les rôles scolaires `director`, `admin`, `accountant`, `registrar`, `teacher` et `admissions` sont portés par `school_memberships` et résolus pour un seul établissement.
- Le rôle plateforme `dev` est résolu séparément via `app_user_roles` ; il n'est pas un `SchoolRole` et ne donne aucun accès métier tenant implicite.
- Les routes scolaires doivent vérifier séparément la session, le membership actif, le tenant, la capacité du rôle, la RLS et l'entitlement du module lorsqu'il est requis. La couverture complète des entitlements reste ouverte dans #307 ; ne pas présenter cette exigence comme achevée.
- `user_metadata` n'est jamais une source d'autorité. Les privilèges PostgreSQL et les policies RLS sont des contrôles distincts.
- Le dernier DEV actif est protégé par un trigger transactionnel.
- `audit_logs` est append-only côté utilisateur. Les triggers conservent les changements académiques ; les ADMIN ne disposent que des colonnes du flux récent, le journal détaillé est DEV uniquement.

### Jeu de test

La migration insère une classe réservée `[TEST UNIQUEMENT] UNIVIA — disponibilité 24/7`, trois étudiants fictifs et un cours 00:00–23:59 pour chaque jour (dimanche à samedi). Les lignes ont `is_demo=true`, ne sont pas visibles par ADMIN et sont omises du dashboard normal. Les données de test apparaissent uniquement après migration ; elles ne sont pas ajoutées par le navigateur.

### Suppression et archivage

L'archivage est le comportement normal et préserve les présences. La suppression physique exige la confirmation textuelle `SUPPRIMER DEFINITIVEMENT`. Le schéma historique contient des clés étrangères `ON DELETE CASCADE` : une suppression physique d'étudiant/cours peut supprimer les présences liées (et la suppression d'étudiant peut aussi supprimer ses règlements associés). Cette opération est donc clairement avertie et ne doit jamais être utilisée comme méthode d'archivage.

### Mise en service (obligatoire)

Ne pas déployer les nouvelles routes avant :
1. sauvegarde vérifiée de la base ;
2. validation des migrations et des parcours sur fixtures synthétiques en CI et PostgreSQL éphémère/local. Ne pas créer de second projet Supabase distant, staging, test ou clone ;
3. revue humaine des changements RLS, rôle et données élèves ;
4. configuration de `SUPABASE_SERVICE_ROLE_KEY` côté serveur uniquement ;
5. confirmation de l'adresse e-mail du premier DEV et exécution de `npm run admin:bootstrap-dev` avec les variables de confirmation requises ;
6. essais avec un compte ADMIN et un compte DEV, y compris les accès directs aux API et le scan de la carte démo.

La migration n'est pas appliquée à la base distante par cette branche. Les secrets Vercel/Supabase et l'identité du premier DEV sont des opérations manuelles contrôlées.
