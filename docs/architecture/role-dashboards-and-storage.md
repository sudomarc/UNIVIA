# Dashboards par rôle et isolation multi-écoles

## Routes web

- `/platform/schools` : annuaire des établissements, réservé aux comptes DEV.
- `/<slug>` : redirection vers le dashboard de l'établissement.
- `/<slug>/dashboard` : accueil adapté au rôle actif.
- `/<slug>/team` : invitations, affectation des rôles, suspension/réactivation et association d'une fiche enseignant ; réservé à DEV, directeur et administrateur.
- `/<slug>/school-life` : création des classes, fiches enseignant, cours, élèves, grilles de frais et saisie des présences ; accessible à la direction et au responsable scolarité. L'enseignant dispose d'une vue limitée à ses cours et classes.
- `/<slug>/accounting` : encaissements, dépenses, solde dérivé et saisie comptable ; accessible à la direction, à l'administration et au comptable.

## APIs tenant

Toutes les routes `/api/schools/<slug>/...` résolvent le slug côté serveur avec `resolveSchoolAccess`, puis utilisent un client Supabase portant le JWT utilisateur et filtrent explicitement par `school_id`. RLS reste la seconde barrière.

- `GET /api/schools/<slug>/overview` : indicateurs filtrés selon le rôle.
- `GET/POST /api/schools/<slug>/members` : lister et inviter un membre.
- `PATCH /api/schools/<slug>/members/<userId>` : changer rôle, associer une fiche enseignant ou suspendre/réactiver un membre.
- `GET/POST /api/schools/<slug>/classes` : lister et créer des classes.
- `GET/POST /api/schools/<slug>/teachers` : lister et créer les fiches enseignant ; création réservée à la direction et aux administrateurs.
- `GET/POST /api/schools/<slug>/courses` : lister et créer les cours, avec vérification des conflits classe/enseignant/salle.
- `GET/POST /api/schools/<slug>/students` : rechercher/lister et créer des élèves.
- `GET/POST /api/schools/<slug>/attendance` : consulter les présences et enregistrer une saisie manuelle depuis le workspace Vie scolaire.
- `GET/POST /api/schools/<slug>/school-life/fees` : consulter et créer les grilles de frais par classe.
- `GET /api/schools/<slug>/accounting` : synthèse financière de l'établissement.
- `GET /api/schools/<slug>/accounting/lookup?q=...` : recherche minimale d'un élève pour rattacher un règlement ; seules les informations nécessaires à la facturation sont renvoyées.
- `POST /api/schools/<slug>/accounting/payments` : enregistrer un règlement et signaler une saisie identique.
- `POST /api/schools/<slug>/accounting/expenses` : enregistrer une dépense.
- `GET /api/schools/<slug>/school-life/fees` et `POST` : gérer les grilles de frais par classe.
- `GET/POST /api/platform/schools` : annuaire et création d'établissements réservés à DEV.

## Rôles

- **DEV / Super Admin** : voit tous les établissements et peut ouvrir leur contexte pour assistance.
- **director** : pilotage de l'établissement, données académiques et financières, gestion d'équipe.
- **admin** : administration opérationnelle, données académiques et financières, gestion de l'équipe selon la matrice d'attribution.
- **accountant** : consultation financière, enregistrement des règlements et dépenses. La recherche de règlement ne renvoie que le nom, la classe et le matricule de l'élève. Pas d'accès général aux dossiers scolaires.
- **registrar** : classes, élèves, cours et grilles de frais. Pas d'accès à la comptabilité.
- **teacher** : ses cours, les élèves de ses classes affectées et l'enregistrement des présences de ses propres cours.

Le rôle de plateforme est lu dans `app_user_roles` (DEV/anciens ADMIN). Le rôle scolaire est lu dans `school_memberships`. Les métadonnées modifiables par l'utilisateur ne sont pas une source d'autorisation. Une appartenance suspendue est un refus d'accès explicite et ne retombe pas vers le rôle ADMIN historique.

## Provisionnement des établissements

Le Super Admin DEV peut créer un établissement avec un nom et un slug unique depuis `/platform/schools`. L'établissement est créé actif, non-demo, sans compte ni données scolaires précréés. Le DEV ouvre ensuite son URL `/<slug>`, puis utilise la gestion d'équipe pour inviter le directeur initial.

## Invitation et cycle de vie des comptes

- L'invitation crée un nouvel utilisateur Supabase Auth et son appartenance scolaire. Les comptes Auth déjà existants ne sont pas encore réinvités/rattachés automatiquement par l'interface.
- Le compte doit finaliser l'invitation en définissant un mot de passe avant d'accéder à l'application.
- `AUTH_ACCOUNT_REDIRECT_URL` doit pointer vers une URL HTTPS se terminant par `/auth/complete`.
- La clé `SUPABASE_SERVICE_ROLE_KEY` n'est utilisée que dans les handlers serveur pour l'administration Auth et les vérifications minimales de rattachement ; elle n'est jamais envoyée au navigateur.
- Un utilisateur scolaire ne possède qu'une appartenance, conformément à la contrainte unique `school_memberships.user_id`.
- Le rôle Enseignant exige une association à une fiche `teachers` de la même école.
- Le dernier directeur actif est protégé contre la suspension ou le déclassement par l'API de gestion d'équipe.

## URLs et contexte

Le slug est résolu vers `schools.id` côté serveur. Les clients ne sont jamais autorisés à choisir un `school_id` arbitraire. Le middleware contrôle les dashboards et les pages d'équipe ; les autres pages et toutes les API résolvent également la session et l'appartenance côté serveur. Les tokens renouvelés sont réécrits dans les cookies httpOnly.

## Storage

Les nouveaux documents doivent être téléversés dans le bucket privé `school-documents` sous le chemin `<school_uuid>/<resource>/<filename>`. Les policies contrôlent l'identifiant d'école du membership et le rôle pour SELECT, INSERT, UPDATE et DELETE.

Le bucket historique `students` reste public pour compatibilité des URLs de photos existantes ; il ne doit pas recevoir de nouveaux documents confidentiels. La migration des anciennes photos vers un bucket privé et des URLs signées est une étape distincte avant de pouvoir considérer tout le stockage comme privé. Le bucket `school-documents` est réservé aux memberships scolaires autorisés ; les comptes DEV ne contournent pas ces politiques Storage par défaut.

## Limites encore ouvertes

- Les anciens endpoints `/api/students`, `/api/courses`, `/api/attendance`, `/api/comptabilite` et `/api/scolarite` sont conservés pour compatibilité historique. Ne pas les utiliser depuis les nouvelles interfaces tenant : plusieurs écritures anciennes n'ajoutent pas explicitement le `school_id` et peuvent donc être refusées par RLS sur les écoles autres que l'établissement historique. Les nouvelles pages doivent utiliser exclusivement les endpoints tenant ci-dessus.
- Les traitements scanner PWA et mobile ne sont pas encore migrés vers le contexte d'établissement. Ne pas attribuer à ces clients de nouveaux rôles scolaires avant cette migration.
- La création des classes, fiches enseignants, cours et élèves est incluse. Les interfaces de modification, d'archivage et de suppression de ces ressources restent à terminer.
- Les grilles de frais sont créables, mais la modification et la suppression d'une grille ne sont pas encore exposées par l'interface tenant.
- Le bucket historique public `students` et les photos existantes restent un périmètre de migration séparé.
- La facturation SaaS, les abonnements, les limites par forfait et les actions commerciales du Super Admin ne sont pas implémentés.
- Le dashboard enseignant dépend de `school_memberships.teacher_id` ; une fiche enseignant doit exister avant l'invitation du compte.

## Mise en service

1. Tester toutes les migrations multi-écoles et de permissions, notamment `20261128235000_school_roles_storage.sql`, `20261128235900_school_role_scope_hardening.sql` et `20261128235930_school_schedule_conflict_scope.sql`, dans une base de staging restaurée.
2. Créer deux écoles, puis tester la création de classes, enseignants, cours et élèves avec des comptes distincts par rôle.
3. Créer des comptes distincts par rôle et deux écoles ; tester les refus inter-écoles, les suspensions, les changements de rôle et le refus des anciens endpoints hors tenant.
4. Vérifier les opérations financières avec un compte comptable : lookup minimal, règlement, détection de doublon et dépense.
5. Vérifier l'enregistrement des présences par un enseignant, y compris le refus d'un cours ou d'une classe non attribué.
6. Tester les chemins Storage valides et invalides, y compris upsert (INSERT + SELECT + UPDATE).
7. Migrer les endpoints historiques non couverts (modification/suppression élèves, classes, cours, enseignants), le scanner et le client mobile vers le contexte tenant.
8. Migrer les anciennes photos publiques si la confidentialité est requise.
9. Appliquer les migrations en production seulement après approbation explicite.

## État de la base connectée et verrou de mise en service (28 novembre 2026)

Les PR #123, #124 et #125 ont intégré l'architecture multi-écoles dans Git. Toutefois, le projet Supabase connecté `univia` a été contrôlé en lecture seule le 28 novembre 2026 et ne contient pas encore cette fondation :

- les tables `schools` et `school_memberships` sont absentes ;
- les tables actuelles `students`, `classes`, `courses`, `attendance`, `fees`, `payments` et `expenses` ne comportent pas le `school_id` attendu par le modèle tenant ;
- l'historique des migrations ne contient pas les migrations multi-écoles des PR #123 à #125 ;
- les tables legacy `fees`, `payments` et `expenses` existent déjà, avec RLS activé et sans privilèges `anon`, mais elles étaient vides au moment du contrôle.

Le déploiement Production Vercel actuellement observé pointe encore vers le commit antérieur aux PR #125 et #126. La configuration Git Vercel qui désactive les déploiements automatiques est bien fusionnée dans `main`, mais aucun nouveau déploiement manuel n'a encore été lancé après cette fusion.

**Conséquence :** ne pas inviter de comptes scolaires, ne pas annoncer l'isolation multi-écoles comme active et ne pas déployer le code tenant en production tant qu'une base de staging n'a pas reçu les migrations dans l'ordre et passé les tests de cloisonnement. Les migrations distantes Production nécessitent une approbation explicite du mainteneur.

## Vérifications de sécurité complémentaires

Le conseiller Supabase a signalé un `search_path` mutable sur les fonctions historiques `public.upsert_etudiant`, `public.upsert_cours` et `public.upsert_classe`. La migration incrémentale `20261129001000_harden_legacy_upsert_search_path.sql` a été ajoutée dans cette branche : elle conserve `SECURITY INVOKER`, fixe `search_path = ''` et qualifie explicitement les tables. Elle n'a pas été appliquée à la base connectée ; elle doit être revue puis testée en staging avant Production.

La protection des mots de passe compromis dans Supabase Auth est désactivée dans la configuration observée. Aucun paramètre Auth n'a été modifié. Cette protection doit être activée dans le Dashboard Supabase (Authentication → Settings → Password security) après validation de l'impact sur les parcours de connexion et de réinitialisation.

Les clients scanner PWA et mobile restent à migrer vers le contexte de tenant. Les anciennes routes `/api/students`, `/api/courses` et `/api/attendance` ne doivent pas être exposées aux nouveaux rôles scolaires comme s'il s'agissait d'API multi-écoles.
