# Glossaire métier UNIVIA

**Statut :** référentiel de vocabulaire et de responsabilités pour le cadrage produit du 29 novembre 2026.  
**Périmètre :** MVP pilote défini dans [l'issue #151](https://github.com/sudomarc/UNIVIA/issues/151), puis architecture universitaire cible.  
**Décisions institutionnelles :** les règles pédagogiques, critères d'admission, barèmes et durées de conservation doivent être confirmés par chaque établissement avant implémentation.

Ce document distingue les concepts métier, les noms historiques de l'application et les composants qui restent à construire. Une route ou une table existante ne vaut ni validation du processus métier ni preuve de son isolation.

## 1. Vocabulaire de référence

| Terme | Définition retenue | Frontière à respecter |
| --- | --- | --- |
| **Établissement** | Organisation cliente qui possède ses données, ses utilisateurs scolaires, ses paramètres et ses modules souscrits. Dans le modèle SaaS, c'est le tenant. | school_id identifie le périmètre de données ; le navigateur ne le choisit pas librement. |
| **Compte Auth** | Identité technique authentifiée par Supabase Auth (auth.users). | Un compte Auth n'est pas, à lui seul, une autorisation sur un établissement. |
| **Membership / appartenance scolaire** | Relation entre un compte Auth et un seul établissement, avec un rôle et un statut. | Un compte scolaire ne peut appartenir à deux établissements. Un compte suspendu ne gagne aucun droit. |
| **Rôle** | Fonction d'un membre dans un établissement : Directeur, Administrateur, Comptable, Scolarité ou Enseignant. | Le rôle décrit une responsabilité ; il ne remplace ni les contrôles serveur ni l'abonnement. |
| **Permission / capacité** | Action qu'un acteur peut effectuer sur une ressource après vérification du tenant et du statut du compte. | Le masquage d'un menu n'est jamais une autorisation suffisante. |
| **Entitlement** | Activation commerciale d'un module ou d'une fonctionnalité pour un établissement, selon son contrat ou son plan. | Un entitlement ne donne aucun rôle ni permission à une personne. |
| **Candidat** | Personne qui manifeste son intérêt pour une formation et dépose un dossier d'admission. | Le candidat n'est pas encore un étudiant inscrit ni un membre du personnel scolaire. |
| **Candidature** | Dossier d'un candidat auprès d'un établissement, pour une campagne/période et une formation visée. Il regroupe informations, pièces, échanges et décisions. | Les règles de doublon, de campagnes et de candidatures multiples doivent être validées. |
| **Instruction** | Vérification administrative d'une candidature : complétude, conformité des pièces, demandes de complément et préparation du dossier de décision. | L'instruction ne constitue pas, à elle seule, une décision d'admission. |
| **Décision d'admission** | Décision institutionnelle traçable sur une candidature : admission, liste d'attente, refus ou autre résultat approuvé. | Elle identifie l'autorité décisionnaire, la date, le motif et la version publiée. |
| **Admission** | Résultat positif d'une décision sur une candidature. | Elle permet d'engager l'inscription ; elle ne crée pas automatiquement une inscription administrative ou pédagogique. |
| **Étudiant** | Personne enregistrée dans le référentiel étudiant d'un établissement. | Un enregistrement étudiant ne prouve pas qu'il est inscrit pour une année ou un programme donné. |
| **Inscription administrative** | Acte par lequel l'établissement enregistre officiellement l'étudiant pour une année/période et une formation, après contrôle des conditions administratives. | Elle est distincte de la décision d'admission et de l'inscription pédagogique. |
| **Inscription pédagogique** | Inscription d'un étudiant aux enseignements prévus pour son parcours et une période : UE, EC, groupe ou autre unité définie par l'établissement. | Elle ne se déduit pas automatiquement d'une classe historique ou de la seule inscription administrative. |
| **Année académique** | Période institutionnelle de référence portant les inscriptions, enseignements, évaluations et résultats. | Ses dates, son libellé et les chevauchements sont configurés par établissement. |
| **Semestre** | Sous-période d'une année académique utilisée pour organiser enseignements, évaluations et crédits. | Nombre, calendrier et règles de validation relèvent de l'établissement. |
| **Formation / programme** | Parcours d'études menant à une qualification ou un diplôme, avec une structure pédagogique définie. | Une formation n'est pas une classe ; elle peut contenir plusieurs niveaux, semestres et versions de maquette. |
| **Maquette pédagogique** | Version datée du programme : unités, éléments, crédits, coefficients et prérequis applicables à une cohorte ou période. | Une nouvelle maquette ne réécrit pas rétroactivement les résultats déjà obtenus. |
| **Niveau** | Position d'un étudiant dans une formation et une année donnée (par exemple L1, L2, L3, M1, M2, selon le référentiel adopté). | Vocabulaire et équivalences exigent une validation académique. |
| **UE** | Unité d'enseignement : regroupement pédagogique auquel sont rattachés des enseignements et des crédits selon la maquette. | Une UE n'est pas synonyme de cours historique. |
| **EC** | Élément constitutif : composante d'une UE, susceptible d'avoir ses évaluations et son enseignant. | Relations UE–EC et règles de compensation doivent être approuvées. |
| **Crédit** | Unité de mesure de la charge et/ou de la validation d'un enseignement selon le référentiel retenu. | Ne pas inventer valeur, équivalence ou règle de capitalisation. |
| **Groupe pédagogique** | Sous-ensemble d'étudiants affecté à une activité pédagogique, un créneau ou un enseignant. | Distinct de la structure administrative ; les changements sont datés. |
| **Classe historique** | Entité héritée de l'application initiale, portée par la table classes, qui regroupe les élèves/étudiants pour les usages existants. | Ne pas la renommer mentalement en UE, EC, niveau ou groupe LMD. |
| **Cours historique** | Entité héritée de l'application initiale, portée par la table courses, avec notamment une classe et un créneau. | Ne pas l'assimiler à une UE ou un EC. |
| **Frais** | Montant attendu au titre d'une obligation financière identifiée (libellé, montant, période, échéance), affecté selon les règles de l'établissement. | Un frais étudiant n'est pas un revenu d'abonnement SaaS d'UNIVIA. |
| **Règlement** | Enregistrement d'un montant effectivement reçu et imputé à un étudiant et à un frais déterminé. | Solde et statut sont calculés depuis frais et règlements ; toute correction est traçable. |
| **Dépense** | Sortie financière de l'établissement, avec libellé, catégorie, montant et date. | Un grand livre de recettes/dépenses ne prouve pas une comptabilité générale en partie double. |
| **Abonnement SaaS** | Contrat commercial entre UNIVIA et un établissement : plan, période, statut et modules activés. | Distinct des frais étudiants et des memberships. |

## 2. Responsabilités par domaine

Les responsabilités suivantes sont le **contrat fonctionnel cible**. Les rôles techniques actuels sont plus grossiers ; leur matrice doit être vérifiée et centralisée dans [#163](https://github.com/sudomarc/UNIVIA/issues/163). L'établissement doit valider ses délégations et autorités de signature.

| Domaine / acteur | Responsabilités cibles | Ne doit pas faire implicitement |
| --- | --- | --- |
| **Admissions** | Publier les formations/conditions ; recevoir les candidatures ; contrôler leur complétude ; instruire les pièces ; demander des compléments ; préparer et notifier les décisions approuvées. | Créer une inscription administrative ou modifier un dossier étudiant inscrit sans workflow Scolarité. |
| **Scolarité / Registrar** | Tenir le dossier étudiant ; contrôler les pièces ; préparer et valider les inscriptions administratives et pédagogiques selon délégation ; gérer référentiels et corrections autorisées. | Transformer une candidature en étudiant inscrit sans décision validée ; publier une décision si cette autorité ne lui a pas été déléguée. |
| **Direction** | Valider règles, délégations et calendriers ; superviser admissions, opérations académiques et financières ; approuver les actes qui lui sont réservés. | Contourner les workflows, modifier silencieusement les décisions ou accéder à un autre tenant. |
| **Comptabilité / Comptable** | Enregistrer et contrôler les règlements et dépenses autorisés ; vérifier imputations, reçus, soldes et rapports ; corriger par opérations traçables. | Confondre finances de l'établissement, frais étudiants et factures SaaS UNIVIA ; effacer une écriture pour masquer une correction. |
| **Enseignant** | Consulter ses affectations, groupes, séances et listes autorisées ; saisir les activités/présences de son périmètre ; contribuer aux évaluations lorsque livrées et validées. | Accéder à toutes les classes, modifier les inscriptions ou saisir des résultats hors de ses affectations. |
| **Administrateur d'établissement** | Gérer invitations, comptes et paramètres locaux expressément délégués. | S'attribuer un rôle supérieur ou obtenir des droits plateforme. |
| **Super Admin / DEV plateforme** | Administrer le service SaaS, le provisionnement et l'assistance selon des accès distincts et audités. | Être enregistré comme membre scolaire par commodité ou consulter par défaut les dossiers nominatifs. |
| **Candidat / Étudiant / Parent** | Accéder à leur propre espace et aux ressources explicitement associées, lorsque les portails sont livrés. | Obtenir un membership de personnel scolaire ou accéder à un dossier tiers via un identifiant. |

### Séparation Admissions / Scolarité

Le parcours logique est :

1. **Consultation** du catalogue public et des conditions d'admission.
2. **Candidature** : création du dossier, brouillon, soumission et dépôt des pièces.
3. **Instruction Admissions** : vérification, demande de complément et préparation.
4. **Décision institutionnelle** : décision prise par l'autorité désignée, journalisée et publiée selon les règles approuvées.
5. **Préinscription administrative** : contrôle Scolarité des pièces et conditions, sans présumer que toutes les formalités sont satisfaites.
6. **Inscription administrative** : enregistrement pour une année et une formation après validation.
7. **Inscription pédagogique** : affectation aux unités et groupes prévus dans la maquette.
8. **Vie académique** : enseignements, présences, évaluations, résultats et progression selon les modules livrés.

Une candidature admise n'est pas une inscription. Une inscription administrative n'est pas une inscription pédagogique. La conversion d'un candidat admis en dossier étudiant doit être explicite, idempotente et auditée.

## 3. Transitions, autorité et preuve d'audit

Les statuts ci-dessous constituent une **proposition minimale de workflow**, pas un règlement académique approuvé. Valeurs définitives, délais, motifs recevables et possibilités d'appel doivent être validés par l'établissement avant implémentation.

| Objet | Transition proposée | Acteur autorisé cible | Preuve minimale à conserver |
| --- | --- | --- | --- |
| Candidature | Brouillon → soumise | Candidat | Identifiant, version soumise, horodatage, accusé de réception. |
| Candidature | Soumise → en instruction | Agent Admissions habilité | Acteur, date de prise en charge, dossier concerné. |
| Candidature | En instruction → complément demandé | Agent Admissions habilité | Motif, pièces/champs attendus, échéance, notification. |
| Candidature | Complément demandé → complétée / en instruction | Candidat puis Admissions | Pièces/version ajoutées, auteur, horodatage et contrôle. |
| Candidature | En instruction → décision proposée | Admissions | Rapport d'instruction et références des pièces vérifiées. |
| Décision | En attente → admis / liste d'attente / refusé | Direction, commission ou autorité désignée | Décideur(s), résultat, motif, date d'effet, référence et version publiée. |
| Décision publiée | Correction / annulation | Autorité décisionnaire ou délégataire formel | Ancienne/nouvelle valeur, motif, auteur, date et notification corrective. |
| Dossier étudiant | Candidat admis → dossier étudiant créé | Scolarité, après décision validée | Référence de décision, correspondance du candidat, acteur et clé d'idempotence. |
| Inscription administrative | Brouillon → soumise → validée / rejetée | Candidat pour le dépôt ; Scolarité pour le contrôle ; autorité désignée pour validation finale | Année, formation, pièces, contrôles, décideur, motifs et dates. |
| Inscription pédagogique | Non inscrite → inscrite / modifiée / annulée | Scolarité ou délégataire académique | Année/semestre, version de maquette, UE/EC/groupes, acteur et motif. |
| Règlement | Enregistré → corrigé par contre-écriture | Comptable ou acteur de caisse explicitement autorisé | Montant, devise, date, étudiant, frais, reçu/référence, auteur et écriture liée. |
| Membership | Invité → actif → suspendu / révoqué | Administrateur autorisé selon matrice, avec protection du dernier Directeur | Invitation, acceptation, acteur, rôle, établissement, motif et horodatage. |

**Règle générale :** une décision publiée, une inscription validée ou une écriture financière ne doit pas être modifiée par un écrasement silencieux. L'historique doit conserver l'auteur, l'ancienne et la nouvelle valeur, le motif lorsque requis et la date.

## 4. Correspondance avec le modèle technique actuel

Cette table décrit les structures et routes trouvées dans le dépôt ; elle n'affirme pas que toutes sont complètes, sécurisées ou prêtes pour plusieurs tenants. L'inventaire exhaustif relève de [#154](https://github.com/sudomarc/UNIVIA/issues/154), [#159](https://github.com/sudomarc/UNIVIA/issues/159) et [#163](https://github.com/sudomarc/UNIVIA/issues/163).

| Concept métier | Structures actuelles identifiées | Routes présentes dans le dépôt | Limite connue |
| --- | --- | --- | --- |
| Établissement / membership | schools, school_memberships | /api/schools/[slug]/…, /api/platform/schools | Vérifier tenant de session contre slug et auditer chaque route. |
| Étudiant | students | /api/students, /api/students/[id], /api/schools/[slug]/students | Un étudiant n'est pas une candidature ; inscriptions séparées à construire. |
| Classe historique | classes | /api/schools/[slug]/classes et parcours historiques | Ne représente pas le modèle LMD complet. |
| Cours historique | courses | /api/courses, /api/courses/[id], /api/schools/[slug]/courses | Ne représente pas automatiquement UE, EC ou séance universitaire. |
| Présence | attendance | /api/attendance, /api/scan, /api/schools/[slug]/attendance, /api/schools/[slug]/scan | Affectations et contrôles de périmètre à valider. |
| Enseignant | teachers, teacher_activities, teacher_payrolls | /api/teachers, routes activités/paie, /api/schools/[slug]/teachers | Affectations UE/EC–groupe–période à formaliser. |
| Frais / règlement | fees, payments | /api/scolarite/*, /api/schools/[slug]/school-life/fees, /api/schools/[slug]/accounting/payments | Harmoniser autorisation Comptabilité/Scolarité ; solde/statut dérivés. |
| Dépenses | expenses | /api/comptabilite/*, /api/schools/[slug]/accounting/expenses | Périmètre comptabilité générale soumis à #190. |
| Admission / candidature / décision | Aucune table dédiée identifiée dans les migrations examinées | Aucun groupe de routes Admissions dédié identifié dans l'inventaire | À concevoir ; ne pas détourner students pour représenter un candidat. |
| Formation / maquette / UE / EC / inscriptions | Aucun ensemble de tables dédié identifié dans les migrations examinées | Aucun contrat API dédié identifié dans l'inventaire | À concevoir selon #166–#172 et validation institutionnelle. |

### Rôles et capacités observés

src/lib/school-permissions.ts définit actuellement la matrice suivante. Elle est coarse-grained et ne prouve pas que chaque endpoint ou policy RLS l'applique.

| Rôle TypeScript actuel | Capacités déclarées |
| --- | --- |
| director | school_read, academic_write, finance_read, finance_write |
| admin | school_read, academic_write, finance_read, finance_write |
| accountant | school_read, finance_read, finance_write |
| registrar | school_read, academic_write |
| teacher | school_read, teacher_workspace |
| dev | platform et capacités scolaires/financières larges dans ce mapping |

**Écart à traiter :** le schéma school_memberships réserve ses rôles aux membres d'établissement et exclut dev, tandis que le type TypeScript SchoolRole contient encore dev. Le contrat cible sépare les rôles plateforme des rôles scolaires ; voir [ADR-0001](../architecture/adr/0001-single-school-identity.md) et [ADR-0002](../architecture/adr/0002-permissions-and-entitlements.md). L'API historique /api/scolarite/reglement et la matrice de capacités doivent être réconciliées avant de déclarer les autorisations financières terminées.

## 5. Règles de nommage pour les évolutions

- Employer les termes français du présent glossaire dans l'interface et la documentation.
- Employer des noms techniques explicites alignés sur le concept. candidates, applications, admission_decisions, academic_years, programs, curriculum_versions, teaching_units, teaching_elements, administrative_enrollments et pedagogical_enrollments sont des **propositions**, pas des tables existantes.
- Ne pas réutiliser students pour les candidats ni courses pour les UE/EC sans décision et migration explicites.
- Ne pas coder de statuts, coefficients, crédits, compensations, règles de redoublement ou frais qui n'ont pas été validés.
- Chaque transition sensible enregistre acteur, tenant, horodatage, motif lorsque requis et référence de l'objet.

## 6. Décisions encore requises

1. Validation institutionnelle des étapes, statuts et autorités pour admissions et inscriptions.
2. Validation des structures académiques, versions de maquette, crédits, évaluations, délibérations et progression.
3. Délégation exacte de la saisie des règlements entre Scolarité, Comptabilité et caisse.
4. Règles de candidatures multiples, doublons, retrait et conservation des pièces.
5. Confidentialité, consentement et rétention, notamment pour les candidats mineurs et parents/tuteurs.
6. Définition de l'identité parent et des associations au-delà d'un même établissement.

## Références

- [#151 — MVP et marché pilote](https://github.com/sudomarc/UNIVIA/issues/151)
- [#152 — Glossaire et séparation Admissions / Scolarité](https://github.com/sudomarc/UNIVIA/issues/152)
- [#163 — Permissions serveur](https://github.com/sudomarc/UNIVIA/issues/163)
- [#172 — Règles académiques par établissement](https://github.com/sudomarc/UNIVIA/issues/172)
- [#190 — Périmètre financier](https://github.com/sudomarc/UNIVIA/issues/190)
- [#227 — Confidentialité, consentement et conservation](https://github.com/sudomarc/UNIVIA/issues/227)
