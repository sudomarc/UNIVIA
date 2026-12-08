# Glossaire métier — Admissions, Scolarité et parcours étudiant

**Version :** 1.0  
**Date :** 29 novembre 2026  
**Périmètre :** vocabulaire fonctionnel UNIVIA, responsabilités, transitions de dossier et correspondance avec l'existant  
**Statut :** référentiel de vocabulaire ; les décisions confirmées et les propositions à valider sont séparées explicitement

Ce document évite de confondre une candidature, une décision d'admission, une inscription administrative et une inscription pédagogique. Il décrit l'état constaté dans le dépôt et le périmètre produit validé. Il ne crée aucun workflow ni droit d'accès.

## 1. Règles de lecture

Les marqueurs suivants sont employés partout :

- **Décision validée** : décision explicitement inscrite dans le cadrage produit approuvé.
- **Constat du code** : élément retrouvé dans les fichiers, routes, permissions ou migrations consultés sur `main` le 29 novembre 2026.
- **Proposition à valider** : organisation ou transition utile pour le futur workflow, qui ne doit pas être considérée comme une règle métier adoptée ni être implémentée sans validation institutionnelle.

Les règles propres à un établissement (pièces obligatoires, calendrier, frais de candidature, autorité de décision, critères d'admission, délais, recours et conditions d'inscription) ne sont pas inventées par UNIVIA.

## 2. Glossaire

| Terme | Définition fonctionnelle | Frontière à respecter |
| --- | --- | --- |
| **Établissement** | Université ou institut qui utilise UNIVIA et possède son propre contexte de données, ses membres et ses paramètres. | Chaque compte scolaire appartient à un seul établissement selon la décision produit « single ». |
| **Candidat** | Personne qui souhaite intégrer une formation et n'a pas encore achevé le processus d'admission et d'inscription de l'établissement. | Un candidat n'est pas automatiquement un étudiant ; le rôle et le portail candidat ne sont pas présents dans le code actuel. |
| **Dossier de candidature** | Ensemble des informations, choix de formation et pièces soumis pour examen par l'établissement. | Il est distinct du dossier administratif étudiant. Le portail complet est post-MVP. |
| **Candidature** | Demande formelle d'admission à une formation pour une campagne ou période donnée. | Une candidature est un objet de processus ; elle ne doit pas être représentée par une simple ligne `students`. |
| **Instruction** | Examen de la candidature et de ses pièces par le service habilité, selon les règles de l'établissement. | L'instruction prépare une décision ; elle ne vaut pas décision d'admission. |
| **Décision d'admission** | Décision institutionnelle formelle sur une candidature (par exemple admission ou refus), prise par l'autorité compétente. | L'autorité finale et les éventuelles décisions conditionnelles ou listes d'attente doivent être définies par chaque établissement. |
| **Admis** | Candidat ayant reçu une décision d'admission valide pour une formation et une période données. | « Admis » ne signifie ni « inscrit administrativement » ni « inscrit pédagogiquement ». |
| **Étudiant** | Personne suivie dans le registre étudiant de l'établissement après le processus institutionnel requis. | Le moment exact où la personne devient étudiant dans le système doit être aligné sur les règles de l'établissement ; une conversion automatique à la seule décision d'admission n'est pas autorisée par le présent cadrage. |
| **Dossier étudiant** | Dossier administratif durable regroupant l'identité, les informations utiles et l'historique de scolarité de l'étudiant. | Il est distinct du dossier de candidature ; les pièces et données ne sont transférées que selon une règle de conservation et de confidentialité validée. |
| **Inscription administrative** | Formalité par laquelle l'établissement enregistre officiellement l'étudiant pour une formation et une année académique, après les vérifications institutionnelles requises. | Elle est distincte de l'admission et de l'inscription pédagogique. Les pièces, frais, délais et validations nécessaires ne sont pas encore définis globalement. |
| **Inscription pédagogique** | Affectation de l'étudiant à son parcours d'études et aux unités ou enseignements qu'il doit suivre pour une période donnée. | Elle ne remplace pas l'inscription administrative. Ses règles détaillées relèvent du cadrage LMD (#143 et issues dépendantes). |
| **Année académique** | Période de référence organisée par l'établissement pour les activités d'enseignement et les inscriptions. | Ne pas la confondre avec l'année civile ni supposer un calendrier identique dans tous les établissements. |
| **Semestre** | Sous-période d'une année académique, utilisée pour structurer le parcours et les enseignements LMD. | Les dates, numéros et règles de validation doivent être configurables selon l'établissement. |
| **Formation / programme** | Parcours structuré auquel un candidat postule et auquel un étudiant peut être inscrit. | Le catalogue, ses versions, ses conditions et ses habilitations sont des référentiels académiques ; ils ne sont pas établis comme un module complet dans l'existant. |
| **Niveau** | Position d'un étudiant dans une formation (ex. niveau de progression prévu par le programme). | Le champ historique `classes.niveau` ne suffit pas à représenter à lui seul la structure LMD. |
| **UE (Unité d'enseignement)** | Regroupement cohérent d'enseignements dans un programme et un semestre. | Une UE est une entité académique, pas un cours historique ni une classe. |
| **EC (Élément constitutif)** | Élément d'enseignement constitutif d'une UE, auquel peuvent être rattachés cours, évaluations et résultats. | Un EC ne doit pas être assimilé à une UE ni à la table historique `courses` sans décision de modélisation. |
| **Frais de scolarité** | Montant dû au titre d'un tarif ou d'une période défini par l'établissement. | La création d'un frais n'est pas une admission et ne prouve pas une inscription. |
| **Règlement** | Opération financière qui constate la réception d'un montant imputé à un frais. | Un règlement et son statut sont financiers ; ils ne changent pas automatiquement un statut d'admission ou d'inscription. |
| **Scolarité** | Service qui gère les dossiers étudiants, les inscriptions administratives et pédagogiques et le suivi du parcours académique. | Dans le code actuel, le rôle correspondant est `registrar`, sans que cela signifie que tous les processus universitaires soient déjà implémentés. |
| **Admissions** | Service qui organise la réception, l'instruction et la préparation des décisions sur les candidatures. | Le rôle scolaire `admissions` et des routes/migrations d'instruction, de pièces, d'audit et de conversion contrôlée existent dans Git. L'autorité finale est techniquement réservée au `director` mais reste à confirmer institutionnellement ; les migrations et le stockage documentaire ne sont pas vérifiés en Production. |

## 3. Frontière des responsabilités

### Admissions

**Responsabilité métier cible :** gérer le processus avant l'inscription comme étudiant : information sur les conditions, réception des candidatures, contrôle de complétude des pièces, instruction, préparation de la décision et transmission du dossier admis à la Scolarité.

**État du code au 8 décembre 2026 :** le rôle scolaire `admissions` et les routes/migrations relatives aux candidatures, pièces, transitions auditées, vérification documentaire, notifications et conversion contrôlée vers un dossier étudiant sont présents dans Git. La CI PostgreSQL synthétique valide une partie du flux ; cela ne prouve pas le déploiement des migrations, du bucket privé ou de la configuration Auth/SMTP en Production. L'acceptation et le refus sont techniquement réservés au `director`, règle provisoire dont l'autorité institutionnelle reste à confirmer. Le portail candidat web complet et les inscriptions académiques ne sont pas réputés disponibles en Production.

**Ne doit pas faire :** créer directement une inscription pédagogique, modifier les résultats académiques, enregistrer des paiements ou convertir un dossier sans décision institutionnelle.

### Scolarité

**Responsabilité métier cible :** prendre en charge le dossier étudiant après la décision institutionnelle ; gérer la création et l'historisation du dossier étudiant, les inscriptions administratives et pédagogiques, les référentiels académiques, les affectations, les dossiers de parcours et les documents validés.

**Ne doit pas faire :** remplacer l'autorité de décision d'admission, modifier une décision finale sans trace, ou exercer les opérations comptables au seul motif qu'un dossier étudiant lui est accessible.

### Direction

**Responsabilité métier cible :** superviser les Admissions et la Scolarité, approuver les règles institutionnelles et prendre ou valider les décisions relevant de son autorité. Elle peut déléguer certaines décisions à une commission ou à un service selon une règle écrite de l'établissement.

**Point à confirmer :** le décideur final d'admission, les délégations, les seuils et les éventuels recours ne sont pas définis de manière universelle. Le rôle logiciel `director` ne doit pas être interprété comme une décision métier implicite sur tous les dossiers.

### Administrateur d'établissement

**Responsabilité métier cible :** gérer les comptes, invitations, paramètres et opérations techniques déléguées.

**Ne doit pas faire :** décider d'une admission, valider une inscription académique ou obtenir par défaut les droits financiers au seul titre de son rôle administratif.

### Comptabilité

**Responsabilité métier cible :** définir les frais, enregistrer les règlements, suivre les soldes et produire les pièces ou rapprochements relevant du module financier livré.

**Frontière :** la Comptabilité fournit à la Scolarité le statut financier utile lorsque l'établissement l'autorise. Un paiement ne vaut pas admission ; un impayé ne bloque pas automatiquement une inscription sans règle institutionnelle explicite.

**Limite produit :** les frais, règlements et dépenses actuellement documentés ne constituent pas une comptabilité générale en partie double.

### Enseignant

**Responsabilité métier cible :** intervenir sur les groupes et enseignements affectés, suivre les présences et, lorsque les modules futurs seront validés, saisir des évaluations ou notes dans les limites de son affectation.

**Ne doit pas faire :** instruire ou décider une candidature, créer une inscription administrative, modifier les pièces d'admission ou publier seul une décision académique finale.

### Agent de pointage

**Responsabilité métier cible :** capturer une présence par QR uniquement dans une séance et un cours explicitement autorisés, avec les informations minimales nécessaires à la vérification.

**État du code au 8 décembre 2026 :** le cadrage confirme un rôle scolaire autonome et à privilèges minimaux, mais le type `SchoolRole` ne le contient pas et les routes scanner tenant ne l'autorisent pas. Aucune affectation explicite Agent→séance/cours n'est disponible dans le contrat de rôle consulté. L'issue #398 suit l'implémentation serveur, RLS et tests. Il ne faut ni l'assimiler à l'Enseignant, ni lui ouvrir l'accès général aux dossiers étudiants.

**Ne doit pas faire :** consulter les dossiers scolaires complets, modifier les étudiants ou les cours, voir les données financières, administrer les comptes ou consulter l'historique général des présences.

### Candidat, étudiant et parent/tuteur

Ces rôles sont des espaces utilisateurs cibles, mais ne doivent pas être décrits comme déjà disponibles : aucun rôle `candidate`, `student` ou `parent` n'est présent dans le type `SchoolRole` actuel. Les portails correspondants sont à construire avec leurs règles d'identité, de confidentialité et d'association.

## 4. Transitions de statut et preuves attendues

Il faut distinguer les transitions actuellement présentes dans le code des étapes de transfert et d'inscription qui restent à définir.

### 4.1 Capacités présentes et limites

| Étape | Acteur responsable | Transition UNIVIA autorisée dans le code | Preuve / limite |
| --- | --- | --- | --- |
| Réception d'une candidature | Candidat / Admissions | Candidatures présentes selon le workflow existant | La portée de cette tâche ne valide pas le parcours candidat complet ni le déploiement Production. |
| Instruction du dossier | Admissions | Transitions d'instruction et notes internes | Accès tenant-scoped ; Admissions ne possède pas de permission académique générale. |
| Décision d'admission | Direction | Acceptation/refus réservés au `director` | Règle technique provisoire, à confirmer par l'établissement. |
| Transmission d'un dossier admis | Admissions vers Scolarité | Aucune transition automatisée | Le canal, le contenu minimal et l'accusé de réception restent à spécifier. |
| Création / mise à jour du dossier étudiant | Scolarité ou rôle disposant de la capacité académique | Gestion d'une fiche `students` selon les API existantes, sans conversion automatique | Une décision d'admission ne crée pas automatiquement un étudiant ni ne prouve l'inscription administrative. |
| Inscription administrative | Scolarité | Aucun statut d'inscription dédié constaté | À formaliser dans le modèle académique ; ne pas utiliser `students.archived_at` comme statut d'inscription. |
| Inscription pédagogique | Scolarité | Aucun objet d'inscription pédagogique LMD constaté | À formaliser avec année académique, semestre, programme, UE/EC et groupes validés. |

**Conséquence :** le statut `accepted` ne doit apparaître que lorsqu'une décision a été consignée sur la candidature. Il ne prouve ni la création d'une fiche `students`, ni une inscription administrative ou pédagogique. La présence d'un étudiant ne prouve pas davantage une décision d'admission. Le code versionné n'implique pas que le module soit déployé en Production.

### 4.2 Workflow technique actuel et suites à valider

Les handlers et migrations de workflow Admissions sont présents dans Git : transitions d'instruction, événements immuables, vérification des pièces, notifications idempotentes et conversion contrôlée. Le rôle `admissions` peut instruire les dossiers ; le statut final `accepted` ou `rejected` est techniquement réservé au `director`, sous réserve de validation institutionnelle. Les migrations et le bucket privé ne sont pas considérés comme déployés en Production sans preuve de release et de vérification.

| Étape | Acteur | Capacités présentes dans le code | Limite restante |
| --- | --- | --- | --- |
| Brouillon → Soumise | Candidat ou Admissions | Soumission d'une candidature dans les routes existantes | Fonction disponible dans le code ; le parcours complet reste à vérifier. |
| Soumise → En instruction / À compléter | Admissions, direction ou admin | Transitions `under_review` et `additional_docs_requested`, avec notes et historique | Motif structuré et circuit de commission non implémentés. |
| En instruction → Admise / Refusée | Direction (`director`) | Statuts finaux `accepted` et `rejected`, contrôlés par l'API et PostgreSQL | Motifs, référence de délibération et recours restent à valider. |
| Admise → Convertie en dossier étudiant | Acteur autorisé selon le workflow | Une conversion contrôlée et transactionnelle est présente dans les migrations/API Git | L'installation Production, la validation institutionnelle et les règles d'inscription restent à vérifier. |
| Refusée → Réexamen | Autorité de recours désignée | Aucune transition dédiée | Règles de recours non décidées. |

La liste d'attente, l'admission conditionnelle, l'acceptation ou le refus par le candidat, les quotas, les frais de candidature et les recours ne sont pas ajoutés comme statuts obligatoires : leur existence et leurs transitions dépendent du processus institutionnel.

### 4.3 Inscriptions — séquence à spécifier séparément

La séquence cible doit préserver trois objets distincts :

1. **Décision d'admission** : l'établissement autorise l'accès à une formation.
2. **Inscription administrative** : Scolarité enregistre la personne dans l'établissement pour une formation et une année académique, après les contrôles formellement adoptés.
3. **Inscription pédagogique** : Scolarité affecte l'étudiant à son parcours, semestre, UE/EC et groupes selon les règles académiques validées.

L'ordre « admission → inscription administrative → inscription pédagogique » est la séparation cible à conserver. Les états détaillés, les pièces requises, les dates, le renouvellement annuel, les conditions financières et les acteurs de validation restent à arrêter avec l'établissement. Aucun de ces contrôles ne doit être codé comme une condition bloquante sans décision documentée.

### 4.4 Exigences d'audit

Pour chaque transition future, le système devra conserver au minimum :

- l'identifiant du dossier et de l'établissement ;
- l'acteur réel, son rôle et l'autorité de délégation éventuelle ;
- l'ancien état, le nouvel état et l'horodatage ;
- le motif et la référence de la décision ou de la pièce pertinente ;
- les corrections, retours, refus et réexamens sans effacer l'historique.

Ces champs constituent une exigence de conception proposée ; le schéma et la politique de conservation devront être validés dans les issues dédiées avant implémentation.

## 5. Correspondance avec le code actuel

**Périmètre vérifié initial :** branche `main`, routes et permissions consultées, `supabase/schema.sql` et les migrations versionnées au 29 novembre 2026. La séparation Admissions ci-dessous reflète l'évolution du code et ne constitue pas une preuve de déploiement Production.

### 5.1 Rôles et capacités observés

Le type `SchoolRole` dans `src/lib/school-permissions.ts` contient les rôles scolaires `director`, `admin`, `accountant`, `registrar`, `teacher` et `admissions`. Le rôle plateforme `dev` est résolu séparément et ne fait pas partie de `SchoolRole`.

La matrice coarse-grained actuelle est :

| Rôle code | Capacités du code | Lecture métier |
| --- | --- | --- |
| `director` | `school_read`, `academic_read`, `academic_write`, `finance_read`, `admissions_read`, `admissions_write` | Pilotage, indicateurs financiers agrégés et contrôle Admissions final ; pas de compte financier individuel ni d'écriture comptable. |
| `admin` | `school_read`, `academic_read`, `academic_write`, `finance_read`, `admissions_read`, `admissions_write` | Administration opérationnelle et instruction Admissions, sans décision finale ni compte financier individuel. |
| `registrar` | `school_read`, `academic_read`, `academic_write` | Rôle correspondant à la Scolarité, sans accès comptable. |
| `accountant` | `school_read`, `finance_read`, `finance_write`, `student_finance_read` | Comptabilité : agrégats, comptes financiers individuels et écritures autorisées. |
| `teacher` | `school_read`, `teacher_workspace` | Enseignant. Dans `school-life`, les cours sont filtrés dans la requête par `teacher_id` ; les requêtes classes/étudiants s'appuient sur les policies RLS pour limiter les lignes aux classes avec un cours actif affecté à cet enseignant. |
| `admissions` | `school_read`, `admissions_read`, `admissions_write` | Candidatures, pièces et instruction dans le tenant ; aucune capacité académique ou financière générale. Décision finale réservée au `director`. |

`finance_read` est réservé aux indicateurs agrégés. `student_finance_read` protège les comptes individuels des étudiants et n'est accordé qu'à `accountant`. `finance_write` est réservé aux opérations comptables d'écriture.

### 5.2 Routes vérifiées

| Route observée | Accès constaté | Domaine et limite |
| --- | --- | --- |
| `GET/POST /api/schools/{slug}/students` | Lecture pour dev, director, admin, registrar et teacher (champs limités pour teacher) ; création avec `academic_write` | Liste et création de fiches étudiant ; aucun contrôle d'admission ou d'inscription LMD. |
| `GET /api/schools/{slug}/school-life` | Teacher avec profil enseignant associé, ou rôle `academic_write` | La requête filtre directement les cours par `teacher_id`; les requêtes classes/étudiants ne portent que les filtres tenant/démo/archivage et dépendent des policies RLS pour la restriction par affectation des enseignants. Aucune instruction de candidature. |
| `GET/POST /api/schools/{slug}/school-life/fees` | `academic_write` | Référentiel de frais ; permission actuelle à revoir avec la séparation financière cible. |
| `GET /api/schools/{slug}/accounting` | `finance_read` | Consultation des règlements, dépenses et totaux de l'établissement. |
| `POST /api/schools/{slug}/accounting/payments` | `finance_write` | Enregistrement d'un règlement après contrôle de l'étudiant, du frais et du tenant. |
| `POST /api/schools/{slug}/accounting/expenses` | `finance_write` | Enregistrement d'une dépense. |
| `GET/POST /api/schools/{slug}/teachers` | Lecture pour dev, director, admin, registrar ; création pour dev, director, admin | Gestion des fiches enseignants, pas des admissions. |
| `GET/POST /api/schools/{slug}/members` | Gestion par dev, director ou admin | Invitations et membership d'établissement ; il ne s'agit pas de candidatures universitaires. |
| `GET /api/schools/{slug}/admissions/applications` et `GET/PATCH .../{id}` | `admissions_read` / `admissions_write` pour direction, admin et Admissions ; seuls les directeurs décident | Lecture tenant-scoped, notes et transitions d'instruction ; pièces et décisions protégées par RLS/trigger. |

Les endpoints historiques `/api/scolarite/*` et `/api/comptabilite/*` existent aussi. Les lectures détaillées et les écritures financières historiques utilisent désormais les capacités `student_finance_read` / `finance_write` après résolution du membership. Les routes `/api/scolarite/frais` restent dédiées aux grilles tarifaires. Ces endpoints ne doivent pas être assimilés aux futurs contrats Admissions ni réutilisés pour contourner le contexte tenant.

### 5.3 Tables et objets observés

Les objets présents dans le schéma de référence et les migrations consultées comprennent notamment :

- `schools`, `school_memberships` : établissement et appartenance utilisateur ;
- `students`, `classes`, `courses`, `teachers` : modèle scolaire existant ;
- `attendance`, `teacher_activities`, `teacher_payrolls` : présence et activités enseignants ;
- `fees`, `payments`, `expenses` : frais, règlements et dépenses ;
- `candidates`, `admission_programs`, `applications`, `application_documents`, `application_events` : identités candidates, programmes et dossiers de candidature ;
- `app_user_roles`, `audit_logs` : rôles et audit.

Les handlers et migrations de conversion contrôlée d'un candidat accepté vers un dossier `students` existent dans Git ; ils ne valent pas preuve de déploiement Production. Les objets d'inscription administrative/pédagogique et le modèle LMD complet (années académiques, semestres, UE, EC et inscriptions pédagogiques) restent à compléter dans l'epic #143.

La colonne `students.archived_at` sert à l'archivage technique d'une fiche ; elle ne représente ni un refus d'admission, ni une désinscription, ni une fin de parcours. De la même manière, les statuts financiers calculés (`regle`, `partiel`, `impaye`, `sans-frais`) ne sont pas des statuts académiques.

## 6. Décisions institutionnelles encore nécessaires

Avant de compléter le workflow Admissions ou de clôturer toutes les règles de transition, l'établissement pilote doit confirmer :

1. si la règle provisoire du code — décision finale par le Directeur — reflète l'autorité qui signe, ou si une commission/délégation doit être configurée ;
2. le calendrier, les critères et les pièces exigées pour chaque formation ;
3. les issues possibles (admis, refusé, conditionnel, liste d'attente) et les motifs normalisés ;
4. les modalités de notification, d'acceptation, de recours et de réexamen ;
5. le point exact de création du dossier étudiant et les règles de conservation des pièces de candidature ;
6. les justificatifs et validations nécessaires à l'inscription administrative ;
7. les conditions de renouvellement annuel et les acteurs responsables de l'inscription pédagogique ;
8. l'éventuel lien entre frais, paiements et inscription, sans blocage financier implicite.

Ces décisions doivent être consignées avec leur propriétaire, leur date et leur périmètre. UCAO-UUCo est l'établissement prioritaire à approcher pour le pilote ; son accord, son sponsor et ses règles administratives ne sont pas réputés acquis.

## 7. Références

### Dépôt

- [Architecture produit](./produit-architecture.md)
- [Permissions actuelles](../src/lib/school-permissions.ts)
- [Navigation établissement](../src/lib/school-navigation.ts)
- [Contexte d'accès établissement](../src/lib/school-access.ts)
- [API étudiants par établissement](../src/app/api/schools/[slug]/students/route.ts)
- [API Scolarité / vie scolaire](../src/app/api/schools/[slug]/school-life/route.ts)
- [API frais de scolarité](../src/app/api/schools/[slug]/school-life/fees/route.ts)
- [API Comptabilité](../src/app/api/schools/[slug]/accounting/route.ts)
- [API règlements](../src/app/api/schools/[slug]/accounting/payments/route.ts)
- [API dépenses](../src/app/api/schools/[slug]/accounting/expenses/route.ts)

### Décisions produit

- [UNIVIA — Cadrage produit et audit fonctionnel](https://app.notion.com/p/42731ae8429b814da851d5d6e1b63150)
- [UNIVIA — Marché initial, pilote et MVP vendable (validé)](https://app.notion.com/p/42731ae8429b8161bf7ad075ac7f1de6)
- [Issue #151 — Marché initial, pilote et périmètre MVP](https://github.com/sudomarc/UNIVIA/issues/151)
- [Issue #152 — Glossaire et séparation Admissions / Scolarité](https://github.com/sudomarc/UNIVIA/issues/152)
- [Issue #163 — Permissions serveur et matrice de tests](https://github.com/sudomarc/UNIVIA/issues/163)
- [Issue #166 — Modèle relationnel LMD](https://github.com/sudomarc/UNIVIA/issues/166)

## 8. Historique

| Version | Date | Changement |
| --- | --- | --- |
| 1.0 | 2026-11-29 | Création du glossaire, séparation des responsabilités, cartographie du code actuel et propositions de transitions à valider. |

## Identifiants permanents du dossier étudiant

| Terme | Définition | Règle UNIVIA |
| --- | --- | --- |
| Matricule étudiant | Identifiant humain du dossier étudiant, permanent et attribué une seule fois. | Généré côté base, unique dans l'établissement, immuable et jamais réattribué. Il ne change pas lors d'un redoublement, d'un changement de formation ou d'un archivage. Les dossiers historiques restent sans matricule tant qu'un backfill n'a pas été approuvé. |
| Jeton QR étudiant | Valeur technique opaque encodée dans le QR de la carte étudiant. | Distinct du matricule, sans donnée personnelle, généré côté serveur et révocable par rotation. Seul le jeton actif est accepté par le scanner ; l'ancien jeton est conservé sous forme de hash dans l'historique de révocation. |

Le matricule sert à identifier le dossier dans les interfaces et documents. Le QR sert uniquement à retrouver le dossier dans le flux de scan. Aucun écran ne doit présenter le jeton QR comme un matricule.
