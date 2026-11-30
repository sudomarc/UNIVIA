# Definition of Done — UNIVIA

**Statut :** règle de livraison du dépôt  
**Portée :** web, PWA scanner, application Expo, API, base Supabase, documentation et exploitation  
**Référence produit :** roadmap GitHub #140 · issue #155

Ce document distingue le fait qu'un changement soit codé de sa validation dans un environnement donné et de l'autorisation de le commercialiser. Une page, un endpoint, une table ou un build qui existe ne constitue pas, à lui seul, une fonctionnalité terminée.

## 1. Principes non négociables

1. Une exigence doit être traçable à une issue et à des critères d'acceptation observables.
2. Une décision métier ou technique encore ouverte reste ouverte : elle ne doit pas être remplacée par une hypothèse silencieuse dans le code.
3. Les contrôles de rôle, de membership, de tenant et d'abonnement sont appliqués côté serveur. Masquer un bouton ou une route dans l'interface n'est pas un contrôle de sécurité.
4. Une donnée ou un fichier d'un établissement ne doit pas être accessible à un autre établissement. Les contrôles doivent être testés à la couche réellement concernée (API, PostgreSQL/RLS, Storage, PWA et mobile).
5. Les tests et résultats annoncés correspondent à des commandes ou scénarios réellement exécutés. Une vérification non exécutée est indiquée comme telle.
6. Les exemples et tests utilisent des données fictives. Aucun secret, token, clé privée ou donnée réelle d'élève ne doit être ajouté au dépôt ou aux journaux.
7. Aucune migration distante, modification de Production ou opération destructive n'est effectuée sans autorisation explicite du mainteneur, sauvegarde vérifiée si applicable et revue humaine.
8. Le modèle d'identité scolaire reste `single` : un compte scolaire appartient à un seul établissement. Les comptes Super Admin plateforme sont distincts des memberships scolaires.
9. Abonnement et permissions sont deux contrôles distincts : un abonnement actif n'accorde pas un rôle et un rôle ne débloque pas un module non souscrit.

## 2. Definition of Done d'une fonctionnalité

Une fonctionnalité peut être déclarée **terminée au niveau développement** seulement lorsque tous les points applicables sont satisfaits.

### 2.1 Cadrage et traçabilité

- [ ] L'issue décrit le problème, le résultat attendu, le périmètre et des critères d'acceptation testables.
- [ ] Les rôles concernés, les données manipulées, le tenant, les permissions et les modules/entitlements concernés sont identifiés.
- [ ] Les dépendances et décisions administratives ou produit sont liées. Les décisions non obtenues sont explicitement signalées comme bloquantes ou hors périmètre.
- [ ] Les états « vide », « chargement », « succès », « erreur », « accès refusé » et les cas limites utiles sont définis.

### 2.2 Parcours fonctionnel

- [ ] Le parcours fonctionne de bout en bout, et pas seulement à travers une maquette, un écran ou une table.
- [ ] L'interface appelle les API réellement prévues et traite leurs réponses, erreurs et états de chargement.
- [ ] Les validations métier sont effectuées côté serveur ; les validations client ne sont qu'une aide ergonomique.
- [ ] Les écritures sensibles sont idempotentes ou protégées contre les doublons lorsque le parcours l'exige.
- [ ] Les messages présentés à l'utilisateur ne divulguent ni secrets, ni données d'un autre établissement, ni détails internes sensibles.

### 2.3 Autorisations, tenant et abonnement

- [ ] Chaque API protégée vérifie l'identité, le membership actif et le rôle/capacité requis côté serveur.
- [ ] Le tenant est déterminé depuis le contexte authentifié et vérifié côté serveur ; un `school_id` ou slug envoyé par le navigateur n'est jamais accepté sans contrôle.
- [ ] Les scénarios d'autorisation comprennent au moins un cas positif et un cas de refus pour les rôles concernés.
- [ ] Les scénarios multi-tenant utilisent au minimum deux établissements fictifs et vérifient les lectures, écritures et relations croisées pertinentes.
- [ ] Les policies RLS protègent les tables concernées même en accès direct à PostgreSQL via le rôle applicatif prévu.
- [ ] Les accès Storage vérifient le tenant et l'autorisation de la ressource ; les fichiers privés ne sont pas rendus publics par commodité.
- [ ] L'accès à une fonctionnalité commerciale vérifie l'entitlement côté serveur indépendamment du rôle.

### 2.4 Base de données et migrations

- [ ] Le schéma est compatible avec les données et contrats existants ; aucune réécriture destructive de l'historique des migrations n'est faite.
- [ ] Les clés étrangères, contraintes d'unicité, index et relations tenant-scoped nécessaires sont définis.
- [ ] Les tests couvrent les invariants et les refus attendus, et pas seulement le chemin nominal.
- [ ] Les migrations et scripts SQL font l'objet des validations automatisées reproductibles disponibles en CI et d'une revue humaine. La PR documente précisément ce que ces contrôles couvrent et leurs limites par rapport à PostgreSQL Production ; aucun projet ou environnement Supabase distant supplémentaire n'est créé pour les tester.
- [ ] Le plan indique les effets de bord, la compatibilité, la sauvegarde et la stratégie de retour arrière ou de correction.
- [ ] La revue humaine des changements SQL, migrations, RLS, Auth, Storage sensible et données d'élèves est documentée avant merge.

### 2.5 Tests et preuves

- [ ] Les tests unitaires couvrent les règles métier modifiées.
- [ ] Les tests d'intégration couvrent les interactions API/base/permissions utiles.
- [ ] Les cas négatifs vérifient explicitement les refus d'accès, les données invalides, les memberships suspendus et les conflits pertinents.
- [ ] Les tests E2E couvrent les parcours critiques lorsqu'ils existent ; une absence de couverture est déclarée, jamais masquée.
- [ ] Les tests utilisent exclusivement des données fictives et peuvent être rejoués.
- [ ] Les commandes exécutées, leur résultat et les limites sont inscrits dans la PR.
- [ ] La CI obligatoire est verte avant merge. Une CI en attente, ignorée ou rouge n'est pas un succès.

Les commandes web définies dans le dépôt sont notamment :

```bash
npm run typecheck
npm test
npm run lint
npm run build
```

Les commandes mobiles, à lancer depuis `mobile/`, sont notamment :

```bash
npm run typecheck
npm test
npm run lint
```

La CI peut exécuter des contrôles supplémentaires (audit des dépendances, export Expo, vérification de configuration, syntaxe du scanner). Le workflow versionné fait foi. Vérifier les scripts dans les manifests avant de lancer une commande ; ne jamais déduire qu'un contrôle a réussi parce qu'il est présent dans la CI.

### 2.6 Protection des parcours existants

Pour tout changement qui touche directement ou indirectement ces parcours, joindre une preuve de non-régression :

- [ ] **Cartes QR :** le QR imprimé reste lisible et lié à la bonne identité/ressource ; format, dimensions et mise en page restent imprimables.
- [ ] **Scanner PWA :** caméra, validation du scan, erreurs et confirmation serveur fonctionnent.
- [ ] **Mode hors ligne :** les événements en attente sont conservés, la reconnexion reprend la synchronisation et les doublons sont évités.
- [ ] **Synchronisation :** les retries sont sûrs et ne créent pas plusieurs pointages pour une même opération.
- [ ] **Exports :** contenu, périmètre d'autorisation, encodage et format restent corrects.
- [ ] **Mobile Expo :** les parcours concernés sont vérifiés sur la cible pertinente ; un export/build ne remplace pas un essai réel lorsqu'un comportement matériel (caméra, permissions, stockage, réseau) est en jeu.

Si le changement ne touche pas un parcours, indiquer « N/A » et expliquer brièvement pourquoi dans la PR.

### 2.7 Sécurité, confidentialité et exploitation

- [ ] Aucune clé `service_role` ou autre secret n'est exposé dans le navigateur, la PWA, Expo, une variable `NEXT_PUBLIC_*` / `EXPO_PUBLIC_*`, un commit ou un log.
- [ ] Les journaux ne contiennent pas de secrets ni de données personnelles non nécessaires.
- [ ] Les opérations sensibles disposent d'une traçabilité appropriée et d'un contrôle d'accès.
- [ ] Les changements qui affectent les données d'élèves minimisent les données collectées, affichées, exportées et conservées.
- [ ] Les dépendances, variables d'environnement, limites opérationnelles et éventuels coûts sont identifiés.
- [ ] La documentation technique ou utilisateur concernée est mise à jour.

## 3. Portes de sortie — Production unique

UNIVIA utilise un seul projet Supabase distant : le projet **Production existant**. Aucun projet staging/test, seconde base, clone, branche Supabase distante ou environnement Preview connecté aux données réelles ne doit être créé ou utilisé. Les validations préalables s'effectuent dans le code, en CI et au moyen de tests non destructifs ; elles ne nécessitent pas de base Supabase distante supplémentaire.

### Porte A — Développement et validation CI

- [ ] Les critères d'acceptation, les rôles, les tenants et les données concernés sont identifiés.
- [ ] Les tests unitaires, d'intégration et E2E applicables sont exécutés avec fixtures synthétiques et mocks en CI.
- [ ] Les scripts SQL et migrations font l'objet des contrôles automatisés disponibles et d'une revue humaine ; leurs limites sont déclarées.
- [ ] La CI obligatoire est verte et les commandes réellement exécutées sont documentées.
- [ ] Aucun test ne crée de donnée fictive, de compte de test ou de fichier de test dans les données réelles de Production.
- [ ] Aucun environnement Supabase distinct ni déploiement Preview connecté à Production n'est requis.

Cette porte valide les preuves disponibles dans le code et la CI. Elle ne prétend pas démontrer un comportement distant qui n'a pas été vérifié.

### Porte B — Autorisation d'une modification Supabase Production

- [ ] Le périmètre exact de l'opération (migration, schéma, RLS, Auth, Storage ou données) est décrit.
- [ ] L'état cible Production a été inspecté en lecture seule et les préconditions sont documentées.
- [ ] Les changements SQL, RLS, Auth, Storage et données d'élèves ont fait l'objet d'une revue humaine documentée.
- [ ] Une sauvegarde adaptée est disponible et sa disponibilité/intégrité est vérifiée selon les capacités réellement fournies par le plan.
- [ ] Le plan d'exécution, les effets, risques, compatibilités, vérifications post-opération et stratégie rollback/forward-fix sont documentés.
- [ ] Le mainteneur a explicitement autorisé cette opération Production précise.

Le merge d'une PR, le succès de la CI ou l'existence d'une migration ne valent jamais autorisation de modifier Production.

### Porte C — Modification Production exécutée et vérifiée

- [ ] L'opération est appliquée au projet Supabase Production existant uniquement, par une personne autorisée.
- [ ] Les commandes, horodatages, résultats et éventuels écarts sont documentés sans publier de secrets ni de données personnelles.
- [ ] Les vérifications post-déploiement prévues sont exécutées ; les contrôles de lecture sont privilégiés.
- [ ] Aucun jeu de données synthétique n'est injecté dans les données réelles de Production pour les besoins des tests.
- [ ] Les anomalies, limites et actions de retour arrière/forward-fix sont suivies.
- [ ] Le monitoring et la procédure de traitement d'incident sont disponibles.

### Porte D — Autorisation d'un pilote sur Production

- [ ] Les portes A à C sont satisfaites pour le périmètre concerné et les preuves sont consultables.
- [ ] Un établissement et un référent habilité ont explicitement accepté le périmètre, les rôles et les critères de sortie du pilote.
- [ ] Les scénarios UAT, responsables, support, limites et procédure d'arrêt sont documentés.
- [ ] L'utilisation de données réelles, notamment celles d'élèves potentiellement mineurs, fait l'objet des autorisations et mesures de protection requises.
- [ ] Aucun défaut critique de sécurité, d'isolation, de perte de données ou de cohérence n'est ouvert.

Un établissement ciblé pour la prospection ne doit pas être présenté comme pilote confirmé sans accord explicite.

### Porte E — Prêt à commercialiser

- [ ] Les parcours de bout en bout nécessaires au périmètre vendu sont utilisables par les rôles concernés.
- [ ] Les résultats des tests de bout en bout correspondant aux parcours du périmètre vendu sont effectivement exécutés, enregistrés et consultables (scénarios, résultat, date et preuve/lien) avant d'accorder le statut « Prêt à commercialiser ».
- [ ] L'isolation entre établissements est démontrée par des preuves reproductibles ; leurs limites sont explicites.
- [ ] Les plans, abonnements et modules sont appliqués côté serveur, sans confusion avec les rôles.
- [ ] Les sauvegardes, possibilités de restauration, le monitoring, le support, l'onboarding et la documentation par rôle sont opérationnels.
- [ ] Les limites connues, SLA éventuels, coûts, modalités de support et responsabilités sont explicites.
- [ ] Les sujets contractuels, de confidentialité, de consentement, de rétention et de conformité sont validés par les référents compétents pour les marchés visés.
- [ ] Une démonstration et un parcours d'acceptation reproductibles sont disponibles.

Aucune issue isolée, démo visuelle ou PR mergée ne permet à elle seule d'affirmer qu'UNIVIA est prêt à être vendu.

## 4. Preuves minimales à joindre à une PR

La description de PR doit fournir, selon le périmètre :

| Preuve | Contenu attendu |
| --- | --- |
| Traçabilité | Issue liée, critères d'acceptation et décision/ADR associée |
| Changements | Fichiers et parcours touchés, comportement avant/après |
| Tests | Commandes réellement exécutées, résultat et lien CI |
| Autorisations | Rôles et cas positifs/négatifs vérifiés |
| Multi-tenant | Établissements fictifs A/B et refus inter-tenant, si applicable |
| Données | Migrations, contraintes, seeds fictifs, sauvegarde/rollback, si applicable |
| Non-régression | QR, impression, PWA hors ligne, synchronisation, exports, mobile selon le périmètre |
| Sécurité | Secrets, RLS, Auth, Storage, données d'élèves et revue humaine, si applicable |
| Limites | Tests non exécutés, anomalies ouvertes, décisions et environnement non validés |

## 5. États de livraison à employer

Utiliser un état précis dans l'issue et la PR :

- **Codé — CI non validée :** implémentation terminée, mais les contrôles automatisés applicables ne sont pas tous exécutés ou réussis.
- **Validé en CI :** contrôles automatisés pertinents exécutés avec preuves ; cela ne signifie pas qu'une opération Production a été autorisée ou appliquée.
- **Production autorisée :** la porte B est satisfaite et l'autorisation explicite du mainteneur pour l'opération décrite a été reçue.
- **Production déployée et vérifiée :** la porte C est satisfaite avec preuves post-déploiement.
- **Pilote Production autorisé :** la porte D est satisfaite.
- **Prêt à commercialiser :** la porte E est satisfaite.

Ne pas employer « terminé », « validé », « production-ready » ou « prêt à vendre » comme synonymes. La validation CI, l'autorisation d'une opération Production et la preuve de son exécution sont trois états distincts.

## 6. Références du dépôt

- [Instructions de dépôt](../AGENTS.md)
- [Contribution et revue humaine](../CONTRIBUTING.md)
- [Workflow CI](../.github/workflows/ci.yml)
- [Modèle de pull request](../.github/pull_request_template.md)
- [Roadmap UNIVIA](https://github.com/sudomarc/UNIVIA/issues/140)
