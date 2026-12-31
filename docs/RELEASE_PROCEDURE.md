# UNIVIA — Procédure de release

**Mise à jour :** 2026-12-31
**Branche de production :** `main`  
**Domaine Production vérifié :** [univiaschool.vercel.app](https://univiaschool.vercel.app)

## 1. Architecture de déploiement constatée

- Le projet Vercel `univia` est lié au dépôt GitHub `sudomarc/UNIVIA`.
- Le push du commit `11a8aa5682b62e43559dfe1bea2c048b2b7d3280` sur `main` a produit un déploiement Vercel Git en état `READY`.
- Le domaine Production attaché et vérifié est `univiaschool.vercel.app`.
- `univia.app` n'est pas attaché au projet Vercel contrôlé ; ne pas l'utiliser dans les health checks ou les procédures.
- Le endpoint `https://univiaschool.vercel.app/api/health` a répondu HTTP 200 le 2026-12-16 à 18:30 UTC.
- Vérification GitHub API le 2026-12-31 : `main` est non protégée (`protected: false`), aucun ruleset n'est activé pour la branche, les workflows CI/Android/Desktop sont désactivés manuellement et le dernier run CI accessible a échoué avant exécution sur le blocage de facturation.

## 2. Source unique de déploiement applicatif

Le déploiement Production observé provenait de l'intégration Git native Vercel. Depuis le 2026-12-31, `vercel.json` bloque les déploiements Git de `main` (`git.deploymentEnabled.main = false`) comme défense en profondeur. Ce changement de dépôt ne remplace pas le contrôle Vercel distant : confirmer que ce paramètre est pris en compte par le projet connecté et que le domaine Production ne peut être promu que par le mécanisme autorisé.

Le workflow historique `.github/workflows/vercel-deploy.yml` a été supprimé dans cette mise à jour parce qu'il constituait un second mécanisme de déploiement non opérationnel :
- les secrets `VERCEL_TOKEN`, `VERCEL_ORG_ID` et `VERCEL_PROJECT_ID` étaient vides dans son exécution ;
- le job échouait sur `vercel pull --token=` ;
- il n'attendait pas réellement le résultat de la CI ;
- il affichait une procédure d'approbation qui n'était pas techniquement reliée à la réussite des checks.

La suppression de ce workflow ne désactive pas l'intégration Git Vercel. Avant le garde de dépôt ajouté le 2026-12-31, un push/merge vers `main` déclenchait une release Production via cette intégration. Le comportement effectif du nouveau garde n'est pas encore vérifié par un déploiement Vercel.

**Conséquence opérationnelle :** ne pas considérer `main` protégée ni le garde `vercel.json` effectif avant la vérification distante. Ne pas merger tant que les règles GitHub ne sont pas imposées et que Vercel n'a pas confirmé un mécanisme de promotion avec approbation.

## 2.1 Architecture cible sans publication Production au merge

1. Une PR vers `main` exécute la CI et produit seulement les previews. Aucun workflow du dépôt ne dispose d'un secret Vercel ni n'applique de migration.
2. `vercel.json` bloque les déploiements Git pour `main`. Les autres branches restent candidates aux previews selon les réglages réels du projet.
3. Le propriétaire configure et vérifie dans Vercel un flux de promotion distinct : un Preview sélectionné est promu explicitement vers Production après revue, ou un environnement Production dédié est déployé via un job séparé protégé par l'environnement GitHub `production` et ses approbateurs requis. Ne pas supposer que `autoAlias: false` constitue un contrôle d'approbation.
4. Les identifiants Vercel du job de promotion, s'il est retenu, sont limités au projet et stockés dans l'environnement `production`; le job exige l'approbation humaine et une CI verte du SHA exact. Le déploiement reste manuel et auditable. Aucun workflow de promotion n'est fourni tant que les secrets, l'environnement protégé, le contrat Preview→Production et la permission explicite ne sont pas vérifiés.
5. Pour revenir en arrière, le mainteneur promeut un déploiement précédemment vérifié via le dashboard, après confirmation du SHA et autorisation. Ne pas utiliser un déploiement Git ultérieur comme rollback implicite.

**Limite actuelle :** l'API GitHub indique un environnement `production` sans règles de protection; la configuration Vercel de la branche Production n'est pas connectée à cette session. La promotion explicite n'est donc pas encore techniquement mise en place.

## 3. Procédure PR

1. Lire `AGENTS.md`, les instructions locales et l'issue concernée.
2. Créer une branche dédiée ; ne jamais pousser directement sur `main`.
3. Ouvrir une PR vers `main`, avec problème, solution, périmètre, tests réels, limites et risques.
4. Attendre la réussite du workflow CI : typecheck web/mobile, lint web/mobile, tests web/mobile, build web, tests PostgreSQL synthétiques et contrôles configurés. Si le workflow est désactivé, runner indisponible ou facturation bloquante, ne pas merger.
5. Examiner le diff et les résultats ; le job « E2E browser smoke » exécute Chromium sur le dashboard de démonstration et ses fixtures. Il ne constitue pas une recette métier complète QR/mobile ou hors ligne.
6. Le mainteneur effectue la revue et le merge après activation vérifiée des protections GitHub. Le merge ne doit pas publier Production.
7. La publication Production exige une promotion distincte, approuvée, du SHA validé; vérifier ensuite le déploiement Vercel du SHA exact et exécuter le health check sur le domaine vérifié.
8. Consigner le lien de déploiement, le SHA, le résultat du health check et toute anomalie dans l'issue de release.

## 4. Contrôles après déploiement

- Vérifier dans Vercel que le déploiement ciblé est `READY` et que le SHA est celui de la PR fusionnée.
- Vérifier `GET https://univiaschool.vercel.app/api/health` → HTTP 200.
- Tester les parcours non destructifs autorisés, avec comptes de test déjà approuvés.
- Ne pas créer de données synthétiques dans Supabase Production.
- Un health check 200 confirme uniquement la disponibilité de cette route ; il ne prouve ni le bon fonctionnement métier ni la conformité RLS.

## 5. Déploiement de migrations Supabase — gate distincte

Un déploiement web ne signifie pas que les migrations Supabase ont été appliquées.

Avant toute mutation Supabase Production :
1. réconcilier le schéma réel, les policies, grants, Storage et l'historique ;
2. vérifier une sauvegarde disponible et restaurable ;
3. préparer l'ordre d'exécution, les préconditions et le plan de retour/forward-fix ;
4. faire relire les SQL/RLS/ACL/Storage par un humain ;
5. obtenir une autorisation explicite pour l'opération précise ;
6. exécuter uniquement le périmètre autorisé et vérifier immédiatement l'état effectif.

Aucun workflow CI ne doit appliquer automatiquement des migrations à Supabase Production.

## 6. Garde-fous de release à mettre en place côté comptes

La vérification du dépôt trouve `main` non protégée et l'API de règles ne retourne aucun ruleset actif pour cette branche. La procédure humaine ne constitue pas une protection technique. Le propriétaire doit configurer :
- interdiction de push direct sur `main` ;
- PR obligatoire, interdiction force-push et suppression ;
- checks CI requis (au minimum `CI Status`; Desktop Windows si fichiers concernés), avec conversation résolue ;
- un approbateur/revue si souhaité par le mainteneur (pas une exigence de second reviewer selon AGENTS.md);
- garde Vercel vérifiée qui bloque le Git deploy de `main`, puis une promotion Production distincte avec approbation.

Tant que ces protections ne sont pas configurées et testées, suspendre les merges vers `main`. Le changement local de `vercel.json` n'est pas preuve que le projet Vercel distant le respecte.

## 7. Retour arrière

- Identifier le déploiement Production précédent qui était connu comme sain.
- Depuis le dashboard Vercel, examiner le SHA et les détails du déploiement cible avant toute action de rollback.
- Obtenir l'autorisation explicite du mainteneur avant de modifier le trafic Production.
- Après rollback, vérifier le domaine Production et `/api/health`, puis exécuter les smoke tests non destructifs.
- Documenter l'incident et le déploiement restauré.

Ne pas lancer un rollback aveugle ou un `vercel rollback --yes` sans avoir vérifié le projet, l'environnement et la cible.

## 8. État au 2026-12-16

- CI du commit `11a8aa5` : réussie (478 tests web, 28 tests mobile ; typecheck, lint, build et jobs PostgreSQL réussis).
- Intégration Git Vercel : déploiement Production `READY` sur le même commit.
- Workflow GitHub Vercel historique : échec faute de credentials, puis supprimé pour éviter ce mécanisme redondant.
- Supabase Production : migration history, RLS finance, ACL, Storage et Auth comportent encore des écarts documentés dans `docs/MIGRATION_RECONCILIATION_PLAN.md` et `docs/SECURITY_REVIEW_PILOT.md`.
- UAT et Go/No-Go : non réalisés.
