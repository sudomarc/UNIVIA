# UNIVIA — Procédure de release

**Mise à jour :** 2026-12-16  
**Branche de production :** `main`  
**Domaine Production vérifié :** [univiaschool.vercel.app](https://univiaschool.vercel.app)

## 1. Architecture de déploiement constatée

- Le projet Vercel `univia` est lié au dépôt GitHub `sudomarc/UNIVIA`.
- Le push du commit `11a8aa5682b62e43559dfe1bea2c048b2b7d3280` sur `main` a produit un déploiement Vercel Git en état `READY`.
- Le domaine Production attaché et vérifié est `univiaschool.vercel.app`.
- `univia.app` n'est pas attaché au projet Vercel contrôlé ; ne pas l'utiliser dans les health checks ou les procédures.
- Le endpoint `https://univiaschool.vercel.app/api/health` a répondu HTTP 200 le 2026-12-16 à 18:30 UTC.
- La branche GitHub `main` est actuellement signalée comme non protégée (`protected: false`). Les protections de branche ne doivent donc pas être considérées comme actives.

## 2. Source unique de déploiement applicatif

Le déploiement Production observé provient de l'intégration Git native Vercel.

Le workflow historique `.github/workflows/vercel-deploy.yml` a été supprimé dans cette mise à jour parce qu'il constituait un second mécanisme de déploiement non opérationnel :
- les secrets `VERCEL_TOKEN`, `VERCEL_ORG_ID` et `VERCEL_PROJECT_ID` étaient vides dans son exécution ;
- le job échouait sur `vercel pull --token=` ;
- il n'attendait pas réellement le résultat de la CI ;
- il affichait une procédure d'approbation qui n'était pas techniquement reliée à la réussite des checks.

La suppression de ce workflow ne désactive pas l'intégration Git Vercel. Un push/merge vers `main` déclenche toujours un déploiement Production via cette intégration.

**Conséquence opérationnelle :** tant que la branche de production Vercel est `main`, chaque merge dans `main` est une release Production. Ne pas merger un changement destiné à rester en préproduction.

## 3. Procédure PR

1. Lire `AGENTS.md`, les instructions locales et l'issue concernée.
2. Créer une branche dédiée ; ne jamais pousser directement sur `main`.
3. Ouvrir une PR vers `main`, avec problème, solution, périmètre, tests réels, limites et risques.
4. Attendre la réussite du workflow CI : typecheck web/mobile, lint web/mobile, tests web/mobile, build web, tests PostgreSQL synthétiques et contrôles configurés.
5. Examiner le diff et les résultats ; le job « E2E browser smoke » exécute Chromium sur le dashboard de démonstration et ses fixtures. Il ne constitue pas une recette métier complète QR/mobile ou hors ligne.
6. Le mainteneur effectue la revue et le merge. Ce merge déclenche le déploiement Production Vercel.
7. Vérifier le déploiement Vercel du SHA exact, puis exécuter le health check sur le domaine vérifié.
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

La vérification du dépôt a trouvé `main` non protégée. La procédure humaine ne constitue pas une protection technique. Le propriétaire doit configurer, dans GitHub/Vercel si son offre le permet :
- interdiction de push direct sur `main` ;
- checks CI requis avant merge ;
- règle claire de promotion Production, distincte d'une simple validation CI ;
- approbation humaine quand une release doit être publiée.

Tant que ces protections ne sont pas configurées, considérer le merge vers `main` comme une publication Production immédiate.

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
