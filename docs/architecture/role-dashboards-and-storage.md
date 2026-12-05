# Dashboards par rôle et isolation multi-écoles

## Routes web

- `/platform/schools` : annuaire des établissements, réservé aux comptes DEV.
- `/<slug>` : redirection vers le dashboard de l'établissement.
- `/<slug>/dashboard` : accueil adapté au rôle actif.
- `/<slug>/team` : invitations, affectation des rôles, suspension/réactivation et association d'une fiche enseignant ; réservé aux memberships actifs `director` et `admin` de l'établissement.
- `/<slug>/school-life` : création des classes, fiches enseignant, cours, élèves, grilles de frais et saisie des présences ; accessible à la direction et au responsable scolarité. L'enseignant dispose d'une vue limitée à ses cours et classes.
- `/<slug>/accounting` : grand livre détaillé, paiements et dépenses ; réservé au rôle `accountant` (`student_finance_read`). La Direction et l'Administration ne voient que les indicateurs agrégés autorisés dans le dashboard (`finance_read`).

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
- `GET /api/schools/<slug>/accounting` : grand livre détaillé (paiements et dépenses), réservé à `accountant` via `student_finance_read` ; les agrégats destinés à Direction/Administration sont exposés séparément par `/api/schools/<slug>/overview` via `finance_read`.
- `GET /api/schools/<slug>/accounting/lookup?q=...` : recherche minimale d'un élève pour rattacher un règlement ; seules les informations nécessaires à la facturation sont renvoyées.
- `POST /api/schools/<slug>/accounting/payments` : enregistrer un règlement et signaler une saisie identique.
- `POST /api/schools/<slug>/accounting/expenses` : enregistrer une dépense.
- `GET /api/schools/<slug>/school-life/fees` et `POST` : gérer les grilles de frais par classe.
- `GET/POST /api/platform/schools` : annuaire et création d'établissements réservés à DEV.

## Rôles

- **DEV / Super Admin** : gère les métadonnées plateforme et les comptes plateforme. Il n'accède pas directement aux dossiers, paiements, présences ou documents métier d'un établissement. Aucun accès de support inter-établissements n'est activé ; une future exception doit être explicitement limitée et auditée.
- **director** : pilotage de l'établissement, données académiques et indicateurs financiers agrégés (`finance_read`), gestion d'équipe ; aucun accès aux comptes financiers individuels.
- **admin** : administration opérationnelle, données académiques et indicateurs financiers agrégés (`finance_read`), gestion de l'équipe selon la matrice ; aucun accès aux comptes financiers individuels.
- **accountant** : consultation du grand livre détaillé et enregistrement des règlements/dépenses (`student_finance_read`, `finance_write`). La recherche de règlement ne renvoie que les informations minimales nécessaires à la facturation. Pas d'accès général aux dossiers scolaires.
- **registrar** : classes, élèves, cours et grilles de frais. Pas d'accès à la comptabilité.
- **teacher** : ses cours, les élèves de ses classes affectées et l'enregistrement des présences de ses propres cours.
- **admissions** : espace Admissions, candidatures, pièces et historique de son établissement ; aucune donnée scolaire générale ou financière. L'instruction est permise, mais l'acceptation et le refus sont réservés au directeur.

Le rôle plateforme DEV est lu dans `app_user_roles`, séparément du rôle scolaire lu dans `school_memberships`. Les métadonnées modifiables par l'utilisateur ne sont pas une source d'autorisation. Une appartenance absente ou suspendue est un refus d'accès scolaire ; un compte `app_user_roles.admin` sans membership ne récupère pas un accès scolaire dès lors que la table des memberships existe.

## Provisionnement des établissements

Le Super Admin DEV peut créer un établissement avec un nom et un slug unique depuis `/platform/schools`. L'établissement est créé actif, non-demo, sans compte ni données scolaires précréés. Le provisionnement du premier directeur doit se faire par un flux plateforme dédié ; DEV ne doit ni ouvrir le dashboard scolaire ni s'attribuer un membership.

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

Les nouveaux documents doivent être téléversés dans le bucket privé `school-documents` sous le chemin `<school_uuid>/<resource>/<filename>`. Les policies contrôlent l'identifiant d'école du membership et le rôle pour SELECT, INSERT, UPDATE et DELETE. DEV ne contourne pas ces policies Storage.

Le bucket historique `students` reste public pour compatibilité des URLs de photos existantes ; il ne doit pas recevoir de nouveaux documents confidentiels. La migration des anciennes photos vers un bucket privé et des URLs signées est une étape distincte avant de pouvoir considérer tout le stockage comme privé. Le bucket `school-documents` est réservé aux memberships scolaires autorisés ; les comptes DEV ne contournent pas ces politiques Storage par défaut.



## État sécurité et déploiement vérifié — 2 décembre 2026

- **Code** : la matrice TypeScript sépare `finance_read` (agrégats pour Direction/Administration/Comptabilité), `student_finance_read` (détails individuels pour Comptabilité) et `finance_write` (écritures pour Comptabilité).
- **Supabase Production** : **25 policies** contiennent encore une branche `private.is_platform_admin()` (vérifié en lecture seule le 4 décembre 2026), sur `students`, `classes`, `courses`, `attendance`, `teachers`, `teacher_activities`, `teacher_payrolls`, `fees`, `payments`, `expenses`, `audit_logs`, `schools` et `school_memberships`. La fonction `private.is_platform_admin()` renvoie toujours `true` pour un compte `app_user_roles.role = 'dev'` actif. Les migrations correctives #304 et #309 sont présentes dans Git mais absentes de l'historique distant consulté. Les privilèges effectifs `authenticated` incluent encore des droits structurels dangereux (`TRUNCATE`, `REFERENCES`, `TRIGGER`, `MAINTAIN` sur sept tables métier). Ne pas considérer la cible du code comme déployée.
- **CI** : PR #321, #322 et #323 ajoutent des tests PostgreSQL 17 sur des bases synthétiques pour les ACL, le retrait du bypass DEV et la confidentialité des paiements. Les résultats CI ne prouvent pas l'application en Production.
- **Storage Production** : `school-documents` est privé ; `students` reste public mais l'inventaire agrégé a trouvé 0 objet et les 1 404 références `students.photo_url` sont des chemins `/students/...` locaux. Le bucket `admission-documents` utilisé par le code candidat est absent de Production (#318). Aucun fichier/image n'a été téléchargé pendant l'audit.

## Limites encore ouvertes

- Les anciens endpoints `/api/students`, `/api/courses`, `/api/attendance`, `/api/comptabilite` et `/api/scolarite` sont conservés pour compatibilité historique. Ne pas les utiliser depuis les nouvelles interfaces tenant : plusieurs écritures anciennes n'ajoutent pas explicitement le `school_id` et peuvent donc être refusées par RLS sur les écoles autres que l'établissement historique. Les nouvelles pages doivent utiliser exclusivement les endpoints tenant ci-dessus.
- Le mapping PWA/mobile vers les handlers scanner tenant-scoped est présent. PR #267 a été fusionnée le 1er décembre 2026. Les files offline PWA (IndexedDB) et mobile (AsyncStorage) enregistrent l'origine `userId + schoolSlug` ; les éléments sans origine ou d'un autre compte/établissement sont mis en quarantaine et ne sont pas rejoués automatiquement. Le chiffrement au repos des files et sessions locales reste à traiter dans #311.
- La création des classes, fiches enseignants, cours et élèves est incluse. Les interfaces de modification, d'archivage et de suppression de ces ressources restent à terminer.
- Les grilles de frais sont créables, mais la modification et la suppression d'une grille ne sont pas encore exposées par l'interface tenant.
- Le bucket historique public `students` et les photos existantes restent un périmètre de migration séparé.
- La facturation SaaS, les abonnements, les limites par forfait et les actions commerciales du Super Admin ne sont pas encore démontrés en Production ; suivre #307 et #144.
- Le dashboard enseignant dépend de `school_memberships.teacher_id` ; une fiche enseignant doit exister avant l'invitation du compte.

## Mise en service

1. Relire les migrations multi-écoles et de permissions ; exécuter les contrôles statiques et applicatifs de la CI avec des fixtures synthétiques et des mocks. Comparer les migrations au schéma et à l'historique du seul projet Production par inspection en lecture seule.
2. Exécuter `supabase/tests/school_roles_storage.sql` uniquement après avoir confirmé que toutes ses migrations prérequises sont déjà installées dans Production. Ce fichier contient des assertions en lecture seule ; il ne provisionne ni école, ni compte Auth, ni donnée.
3. Tester les refus inter-écoles, les suspensions, les changements de rôle et le refus des anciens endpoints au niveau applicatif avec des fixtures/mocks. Compléter par l'inspection en lecture seule des politiques RLS installées. Ne pas créer de comptes ni de lignes fictives dans Production ; ne pas déclarer un test RLS d'exécution réussi s'il n'a pas réellement été réalisé sans écriture de données.
4. Tester le lookup financier minimal, le règlement, la détection de doublon et la dépense avec des fixtures/mocks ; aucune écriture de test dans les données financières Production.
5. Tester l'enregistrement des présences et les refus d'un cours ou d'une classe non attribué avec des fixtures/mocks ; aucune présence de test dans Production.
6. Vérifier les chemins Storage valides/invalides et les règles upsert avec des tests isolés/mocks, puis inspecter les policies installées en lecture seule. Ne pas téléverser de fichier de test dans le Storage Production.
7. Migrer les opérations historiques non couvertes (modification/suppression élèves, classes, cours, enseignants), puis vérifier le scanner/mobile sur appareils réels après publication de PR #267. Le lien des files offline au tenant d'origine est présent ; chiffrer leur stockage local et vérifier les migrations de session dans #311.
8. Migrer les anciennes photos publiques si la confidentialité est requise.
9. Appliquer les migrations sur Production seulement après revue humaine, autorisation explicite, sauvegarde vérifiée et plan d'exécution/retour.


## Scanner PWA et client mobile multi-écoles

Le scanner PWA et le client Expo possèdent désormais un chemin tenant séparé :

- `GET /api/schools/<slug>/scan/context` : classes/cours du jour, limités à l'établissement et, pour un enseignant, à ses cours attribués.
- `POST /api/schools/<slug>/scan` : prévisualisation QR et écriture d'une présence avec `school_id`, `updated_by` et `source='scan'`. La sélection de cours refuse les choix ambigus ; l'index unique reste l'autorité anti-doublon.
- `GET /api/schools/<slug>/scan/dashboard` : agrégat du tableau de présence avec filtres RLS et `school_id`.
- Les clients obtiennent l'appartenance via `/api/auth/context` et utilisent exclusivement le préfixe tenant pour les opérations scolaires. Un compte sans membership actif ou sans slug valide est refusé ; aucun fallback vers les routes historiques globales n'est autorisé. PR #267 a été fusionnée le 1er décembre 2026 ; la validation de la version publiée et les essais sur appareils réels restent nécessaires.
- Les clients échouent en mode fermé si le contexte d'établissement n'est pas disponible ; aucune bascule automatique vers une API non scopée n'est effectuée. DEV sans membership est refusé par les endpoints tenant.
- Le client mobile et le scanner sont liés à l'identité et au tenant d'origine des files hors ligne ; les tests unitaires couvrent les origines inconnues et les changements de compte/établissement. Le stockage local reste non chiffré (#311).

PR #267 a été fusionnée le 1er décembre 2026 ; sa fusion ne constitue pas à elle seule une preuve de déploiement ni une recette complète sur appareil. L'état réellement installé dans l'unique projet Supabase Production fait foi : comparer les migrations au schéma et à l'historique par des inspections en lecture seule. Les tests CI utilisent des fixtures synthétiques et des mocks ; les scripts SQL fournis sont des assertions en lecture seule, à exécuter uniquement lorsque toutes leurs dépendances sont déjà présentes dans Production. Ne créer aucun projet, aucune base, aucun clone, aucune branche distante, aucun compte ou aucune ligne de test. Toute migration distante exige une sauvegarde vérifiée, une revue humaine, une autorisation explicite et un plan de retour. Les routes legacy restent en place pour la compatibilité, mais ne doivent pas être utilisées pour de nouveaux comptes tenant.
