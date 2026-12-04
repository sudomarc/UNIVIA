# ADR-0002 — Séparer les rôles, permissions et entitlements commerciaux

- **Statut :** accepté comme contrat d'architecture cible
- **Date :** 2026-11-29
- **Portée :** autorisation serveur, RLS, navigation, modules SaaS et API
- **Issues :** #153, #163, #208, #209

## Contexte

UNIVIA doit servir plusieurs établissements et plusieurs fonctions métier. Deux questions différentes doivent rester indépendantes :

- **Qui peut agir ?** Identité, appartenance, rôle et permissions.
- **À quelles fonctionnalités l'établissement a-t-il souscrit ?** Plan commercial et activation des modules.

Un rôle ne donne pas accès à un module non souscrit. Inversement, l'achat d'un module ne donne pas à chaque membre le droit d'effectuer toutes ses opérations.

## Décision

L'autorisation d'une opération scolaire ordinaire requiert simultanément :

1. un établissement actif ;
2. un membership scolaire actif pour l'identité ;
3. une permission correspondant au rôle, à l'action et à la ressource ;
4. un entitlement actif pour le module concerné, lorsque cette fonction est soumise à abonnement.

**Accès scolaire = tenant actif ET membership actif ET permission accordée ET (fonction non soumise à abonnement OU entitlement actif).**

Les fonctions strictement plateforme suivent un chemin d'autorisation distinct, fondé sur le rôle plateforme et une politique d'accès support explicite et auditée.

### Rôle

Le rôle décrit la responsabilité d'un membre dans un établissement. Le vocabulaire de base prévu est :

- director — direction et supervision de l'établissement ;
- admin — administration locale dans les limites de délégation ;
- registrar — Scolarité et dossiers académiques ;
- accountant — fonctions financières autorisées ;
- teacher — enseignements et étudiants affectés.

Admissions, candidat, étudiant et parent/tuteur ne doivent pas être ajoutés arbitrairement aux rôles du personnel. Leurs identités, profils de portail et capacités seront définis avec leurs workflows. La délégation exacte au sein de l'établissement doit être validée avant d'étendre la matrice.

L'ADR-0003 définit explicitement le rôle scolaire `admissions` et ses capacités de traitement des candidatures ; cette exception ne transforme ni les candidats ni les étudiants en memberships scolaires.

Le rôle plateforme dev / Super Admin ne fait pas partie des rôles de membership scolaire.

### Permission / capacité

Une permission exprime une action autorisée sur une ressource (par exemple consulter un dossier, saisir une présence, enregistrer un règlement, corriger une note ou gérer une invitation). Les décisions sont centralisées dans un contrat serveur réutilisable et testées positivement et négativement.

Les capacités coarse-grained actuelles (school_read, academic_write, finance_read, finance_write, teacher_workspace) peuvent servir de regroupements, mais ne suffisent pas pour les opérations sensibles nécessitant limites fines, séparation des tâches ou validation.

### Entitlement

Un entitlement représente l'activation d'un module pour un tenant, à partir d'un plan ou d'une option commerciale. Il doit avoir une source de vérité côté serveur, un état et une période d'effet, et être vérifié par chaque point d'entrée du module.

Noms, tarifs, devises, périodes, dépendances et règles commerciales ne sont pas fixés par cette ADR ; ils relèvent du catalogue et des décisions produit dans #208.

## Points d'application obligatoires

- Pages et composants serveur ; le masquage de navigation ne fait que présenter une interface pertinente.
- Routes API historiques et tenant-scoped, exports et téléchargements.
- Tâches asynchrones, traitements planifiés et synchronisation.
- PWA scanner et API mobile.
- RLS et politiques Storage lorsque des données/fichiers sont concernés.
- Opérations d'assistance et support plateforme.

Le serveur résout d'abord identité et tenant selon [ADR-0001](0001-single-school-identity.md), puis applique le contrôle permission + entitlement. Le client ne choisit pas rôle, permission, entitlement ou tenant.

## État actuel observé dans le dépôt

- src/lib/school-permissions.ts expose roleCanAccess et une matrice coarse-grained.
- director et admin possèdent actuellement les mêmes capacités générales ; cela ne prouve pas que leurs responsabilités ou routes doivent rester identiques.
- accountant possède finance_read et finance_write ; registrar possède school_read et academic_write.
- La PR #261 retire `dev` de `SchoolRole` ; l'identité plateforme est résolue par un garde distinct.
- Le dépôt contient des vues/menus et des groupes de routes historiques et tenant-scoped. La matrice TypeScript ne prouve pas que toutes les API et policies RLS l'appliquent.
- Les issues #208 et #209 suivent le catalogue commercial et le contrôle des entitlements ; aucun contrat de catalogue/entitlement n'est considéré comme validé par cette ADR.

**Point de réconciliation concret :** l'ancienne route `POST /api/scolarite/reglement` demeure protégée par `requireAdmin`, qui exige désormais un membership actif `director` ou `admin` (ou le seul fallback pré-migration lorsque la table est réellement absente). Elle refuse toujours `accountant` et `registrar`. À l'inverse, `POST /api/schools/{slug}/accounting/payments` utilise `resolveSchoolAccess` puis `finance_write`, accordée à `director`, `admin` et `accountant`. Cet écart historique reste volontairement non résolu : la PR #261 ne l'élargit pas et ne retire pas encore l'ancienne route. La migration RLS #261 neutralise le bypass global du rôle plateforme DEV ; les permissions fines par action restent à valider.

> **Vérification du 4 décembre 2026.** Le paragraphe précédent conserve l'état historique observé le 29 novembre 2026. L'état actuel du code a évolué :
>
> - `POST /api/scolarite/reglement` utilise désormais `resolveLegacySchoolCapability(request, "finance_write")`.
> - `POST /api/schools/{slug}/accounting/payments` utilise `resolveSchoolAccess`, puis exige `finance_write`.
> - `finance_write` est accordée à `accountant`; `director` et `admin` disposent de `finance_read`.
> - `POST /api/scolarite/frais` conserve `requireAdmin`.
>
> L'écart de garde entre les deux routes de règlement est donc résolu dans le code. Cela ne prouve pas que les politiques RLS correspondantes sont déployées ou correctement appliquées en Production (#304).

## Alternatives écartées

- **Abonnement attribuant automatiquement les rôles :** écarté, car souscription d'un module et responsabilité d'une personne sont indépendantes.
- **Permissions uniquement dans le menu :** écartées, car API directes, exports, mobile, tâches et Storage contourneraient l'interface.
- **Rôle administrateur global unique :** écarté, car il mélange gestion scolaire, fonctions financières et administration plateforme.
- **Entitlement vérifié uniquement dans le frontend :** écarté, car les appels directs à l'API resteraient possibles.

## Conséquences

- #163 produit une matrice rôle × action × ressource et un service de contrôle serveur central.
- #208 fournit catalogue, plans, dépendances et entitlements par tenant.
- #209 applique le contrôle d'entitlement sur chaque point d'entrée, en plus du membership et de la permission.
- Les écrans distinguent « permission insuffisante » de « module non inclus / inactif ».
- Un changement de plan ne modifie pas les rôles des utilisateurs.
- Un changement de rôle ne modifie pas le contrat commercial de l'établissement.
- Les accès plateforme et opérations sensibles sont historisés avec acteur, cible, justification et durée lorsque pertinent.

## Tests de conformité requis

- [ ] Un compte authentifié sans membership actif est refusé pour les données scolaires.
- [ ] Chaque permission sensible possède des tests positifs et négatifs par rôle pertinent.
- [ ] Un rôle autorisé avec entitlement inactif est refusé sur page, API, export, mobile et tâche concernés.
- [ ] Un entitlement actif sans permission utilisateur ne permet pas l'opération.
- [ ] Un changement de plan n'élargit pas les permissions individuelles.
- [ ] Un changement de rôle ne modifie pas les entitlements du tenant.
- [ ] Une opération plateforme est refusée à un membre scolaire ordinaire, et réciproquement.
- [ ] La correction ou l'annulation d'une opération sensible produit une trace d'audit.

## Hors périmètre

Cette ADR ne décide pas les prix, taxes, obligations fiscales, contrats, périodes de grâce, politique de suspension ni contenu de chaque plan. Elle ne valide pas non plus les règles académiques ou les responsabilités financières propres à un établissement.


## Mise à jour d'implémentation — PR #261

Le résolveur tenant exclut désormais le rôle plateforme DEV ; les routes plateforme sensibles utilisent `requirePlatformDev` ; les routes scolaires exigent une identité et un membership actifs. La migration RLS désactive le bypass général `private.is_platform_admin()` et exclut les identités DEV des résolveurs `current_school_id`, `current_school_role` et `current_teacher_id`.

La matrice coarse-grained ne vaut pas autorisation CRUD universelle. Les différences direction/admin, les opérations financières, l'état financier minimal côté Scolarité, les corrections académiques, les exports, les accès mobiles et les entitlements restent à spécifier et tester avant toute extension.