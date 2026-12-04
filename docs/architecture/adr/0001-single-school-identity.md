# ADR-0001 — Identité scolaire et appartenance single à un établissement

- **Statut :** accepté comme contrat d'architecture cible
- **Date :** 2026-11-29
- **Portée :** Auth, memberships, tenant, API, RLS et migration des comptes
- **Issues :** #153, #156, #158, #160, #161

## Contexte

UNIVIA évolue d'une application historiquement mono-école vers un SaaS multi-établissements. Les données scolaires et les comptes doivent rester cloisonnés. Le modèle doit distinguer les administrateurs de la plateforme des personnes qui travaillent pour un établissement.

Décisions produit validées :
- un compte scolaire appartient à un seul établissement ;
- un enseignant travaillant dans plusieurs établissements utilise des comptes distincts ;
- DEV / Super Admin plateforme est séparé des memberships scolaires ;
- un parent peut être associé à plusieurs étudiants du même établissement sans devenir membre du personnel scolaire.

## Décision

### 1. Identité et membership

1. Supabase Auth fournit l'identité technique (auth.users).
2. Un compte scolaire possède au maximum un enregistrement dans school_memberships, associé à un seul school_id.
3. Le membership porte le rôle scolaire et son statut. Un membership suspendu n'accorde aucun droit opérationnel.
4. Une identité DEV plateforme est gérée dans le registre de rôle plateforme app_user_roles et n'est pas ajoutée à school_memberships.
5. Une URL d'établissement, un slug, un identifiant transmis dans le corps ou un paramètre de requête ne prouve jamais l'appartenance.

L'accès à un dossier scolaire part de la session authentifiée : le serveur résout le membership actif, puis vérifie que l'établissement de la ressource correspond au tenant résolu.

### 2. Enseignants multi-établissements

Un enseignant employé par plusieurs établissements dispose d'une identité Auth distincte par établissement. Aucune identité ne reçoit plusieurs memberships scolaires pour contourner la règle single.

Les historiques et dossiers enseignants restent propres à chaque tenant. Aucune fusion automatique d'identités, d'affectations, d'heures ou de paies entre établissements n'est permise.

### 3. Parents et tuteurs

Un parent/tuteur peut être associé à plusieurs étudiants **du même établissement**. Cette relation est une association de portail, pas un membership scolaire ni un rôle de personnel.

Le futur modèle doit porter explicitement school_id sur l'association, garantir par clés étrangères composites que le parent, l'étudiant et l'association relèvent du même tenant, permettre révocation/audit/consentement, et exposer uniquement les informations autorisées pour les étudiants liés.

**Résolution serveur des identités portail :** un parent/tuteur n'a pas de school_membership et ne doit pas en recevoir un pour accéder au portail. Le serveur authentifie son identité portail, charge les associations parent–étudiant actives qui appartiennent à un établissement donné, puis autorise uniquement les dossiers des étudiants effectivement liés. Le school_id est dérivé de l'association persistée et vérifiée, jamais d'un school_id, slug ou ID d'étudiant librement fourni par le client. Les endpoints portail utilisent ce chemin distinct ; ils ne réutilisent pas un résolveur réservé aux memberships scolaires comme resolveSchoolAccess. Un parent peut voir plusieurs étudiants autorisés du même établissement, mais pas les dossiers d'un autre établissement au travers de cette relation.

Une relation parent–étudiant entre deux établissements différents est interdite par défaut. Un besoin différent exige une décision d'architecture et une validation juridique/institutionnelle distinctes. Le modèle exact d'identité parent (compte unique ou compte distinct par établissement) reste à décider avant le développement du portail ; tant qu'une décision séparée n'existe pas, une identité portail ne doit pas agréger implicitement plusieurs tenants.

### 4. Candidats et étudiants

Les comptes candidats et les futurs espaces étudiants sont des identités de portail, distinctes des memberships du personnel scolaire. Une candidature admise ne crée pas de membership scolaire. La création d'un dossier étudiant et ses inscriptions relèvent d'un workflow Scolarité explicite.

## Invariants techniques

- **Unicité DB :** une contrainte unique sur school_memberships.user_id empêche une identité de posséder deux memberships, y compris lorsqu'un membership est suspendu.
- **Résolution serveur :** pour le personnel scolaire, le tenant courant est résolu depuis l'identité authentifiée et son membership actif ; pour un parent/tuteur, il est résolu depuis une association parent–étudiant active vérifiée côté serveur. Le client ne choisit jamais le tenant.
- **Cohérence de route :** un slug dans /api/schools/[slug]/… est un sélecteur de ressource. Le serveur compare l'établissement ciblé au membership du demandeur.
- **RLS :** les policies vérifient tenant et rôle effectif ; une policy permissive additionnelle ne doit pas élargir les droits involontairement.
- **Relations :** les clés étrangères composites (school_id, id) empêchent les relations entre lignes de tenants différents.
- **Suspension :** un compte ou membership suspendu est refusé à chaque point d'entrée, y compris API directes et traitements différés.
- **Support plateforme :** tout accès transversal DEV est explicite, limité au besoin et audité. Il ne devient pas une permission implicite d'un compte scolaire.
- **Transfert :** le changement d'établissement n'est jamais une mise à jour silencieuse de school_id. Il requiert un processus explicite, une revue des données/historiques et une trace d'audit.

## État actuel observé dans le dépôt

Ces constats portent sur le code versionné, pas sur l'état du projet Supabase distant :

- La migration 20261128233000_multi_school_foundation.sql crée schools et school_memberships, avec unique(user_id) et une contrainte de rôle qui exclut dev.
- Cette migration fournit private.current_school_id(), qui résout un membership actif pour auth.uid(), et private.is_platform_admin(), qui vérifie un rôle dev actif dans app_user_roles.
- À la date de cette ADR, la matrice `SchoolRole` contenait `director`, `admin`, `accountant`, `registrar` et `teacher`. L'ADR-0003 ajoute `admissions` comme rôle scolaire explicite ; `dev` reste exclu du type et du résolveur tenant.
- Le dépôt contient des routes historiques non préfixées et des routes /api/schools/[slug]/…. Leur présence ne prouve pas que toutes appliquent déjà le même contrôle de tenant.
- docs/architecture/multi-school-saas.md décrit une école de démonstration nommée. L'inventaire Production du 29 novembre suivi dans [#228](https://github.com/sudomarc/UNIVIA/issues/228) n'a pas confirmé que le tenant démo actif correspond à cette identité. Ne pas déduire son propriétaire ni modifier ses données à partir de l'ancienne documentation.

## Alternatives écartées

- **Memberships multiples sur un compte :** écartés, car ils rendent ambigu le tenant courant et augmentent le risque d'accès inter-établissements.
- **Simple sélecteur d'école dans le client :** écarté, car l'interface ne prouve pas l'autorisation.
- **DEV modélisé comme rôle scolaire :** écarté, car administration plateforme et responsabilités d'un établissement sont deux domaines de confiance différents.
- **Fusion automatique d'enseignants ou parents multi-écoles :** écartée, car elle pourrait agréger des dossiers et droits de tenants distincts.

## Conséquences

- Les API obtiennent le tenant depuis le contexte authentifié et refusent tout conflit avec un school_id client.
- Services serveur, tâches et exports appliquent le même invariant que les routes web/mobile.
- Les migrations historiques sont réconciliées et les rattachements existants audités avant toute bascule ; aucune affectation vers un tenant supposé.
- Les tests utilisent au moins deux établissements synthétiques A/B et tentent explicitement lectures, écritures, références, scans, fichiers et exports croisés.
- Les transferts et accès de support nécessitent un workflow d'exception audité.

## Tests de conformité requis

- [ ] Une identité ne peut pas créer un deuxième membership, actif ou suspendu.
- [ ] Une identité sans membership scolaire est refusée sur les routes du personnel scolaire ; une identité parent/tuteur sans membership n'accède qu'aux étudiants reliés par une association active vérifiée côté serveur.
- [ ] Un utilisateur de A ne peut pas lire, créer, modifier, supprimer, exporter ou référencer une ressource de B.
- [ ] Changer slug, school_id, ID étudiant, cours ou règlement ne contourne pas le tenant.
- [ ] Une session ou un membership suspendu est refusé dans les API et traitements concernés.
- [ ] Un enseignant multi-école utilise des identités distinctes ; chacune ne voit que ses affectations.
- [ ] Un parent peut voir plusieurs étudiants autorisés dans un établissement, mais aucune relation inter-tenant n'est possible.
- [ ] Un client ne peut pas choisir un school_id ou un slug portail : le tenant est résolu depuis l'association parent–étudiant active ; toute association révoquée ou inter-tenant est refusée.
- [ ] DEV ne crée pas de membership scolaire et chaque accès transversal est contrôlé/audité.

## Sécurité et déploiement

Cette ADR n'autorise aucune migration. Toute modification de Production Supabase exige autorisation explicite du mainteneur, sauvegarde vérifiée, plan d'exécution et de retour, revue humaine et contrôles post-déploiement non destructifs. Les tests utilisent des fixtures synthétiques ou des mocks en CI.


## Mise en œuvre — séparation DEV / établissement

La PR #261 sépare les gardes plateforme et scolaires : `requirePlatformDev` protège les endpoints plateforme ; `requireAdmin` pour les API historiques exige un membership actif `director` ou `admin` (avec compatibilité uniquement si la table des memberships est absente). `resolveSchoolAccess` refuse les comptes DEV, les identités sans membership et tout slug différent du slug du membership.

La migration `20261130011800_block_platform_dev_tenant_rls_bypass.sql` neutralise le bypass RLS transversal et exclut toute identité enregistrée `dev` des résolveurs SQL de tenant. Aucun mode de support transversal n'est activé. Cette migration exige revue et autorisation humaines avant tout déploiement.
