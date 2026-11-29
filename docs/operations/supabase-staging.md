# Environnement Supabase staging — UNIVIA

## État et objectif

Cet environnement est réservé aux tests d'intégration, aux migrations multi-écoles et aux tests d'isolation. Il ne doit contenir aucune donnée réelle d'élève, aucun compte réel et aucun secret de Production.

| Environnement | Projet Supabase | Référence | Région | État |
|---|---|---|---|---|
| Production | `univia` | `hdfefhltqyxiqnuruhlp` | `eu-north-1` | Production existante |
| Staging | `univia-staging` | `dlesqamfecpyvnbzhiiu` | `eu-north-1` | `ACTIVE_HEALTHY` |

Le projet staging a été provisionné le 29 novembre 2026 dans l'organisation CARBONE. Son URL est `https://dlesqamfecpyvnbzhiiu.supabase.co`.

L'identifiant de projet et l'URL Supabase ne sont pas des secrets. Les clés API, mots de passe de base de données et jetons restent dans le gestionnaire de secrets/Vercel.

## Variables Vercel

Les variables Supabase utilisées par l'application doivent être séparées par environnement :

| Variable | Production | Preview |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | URL du projet Production uniquement | URL de `univia-staging` uniquement — configurée |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Clé publique Production | Clé publique de `univia-staging` — configurée |
| `SUPABASE_SERVICE_ROLE_KEY` | Clé privilégiée Production, secret serveur | Clé privilégiée de staging, secret serveur — **à configurer** |
| `UNIVIA_STAGING_SUPABASE_PROJECT_REF` | Non requise | `dlesqamfecpyvnbzhiiu` — configurée |

Les trois variables Preview déjà créées sont limitées à la cible Vercel `preview`. Les variables Production existantes restent limitées à `production`. Aucune clé de Production n'a été copiée dans Preview.

**Blocage restant pour les builds Preview :** le garde de build exige `SUPABASE_SERVICE_ROLE_KEY`. Le connecteur Supabase disponible ne permet de récupérer que les clés publiques ; la clé secrète/service-role de `univia-staging` doit être ajoutée manuellement depuis les paramètres API Keys du projet Supabase staging, dans Vercel avec la cible `preview` uniquement. Ne jamais réutiliser la clé Production.

Ne jamais configurer la même variable Supabase avec une cible `production` et `preview`. Ne pas ajouter `SUPABASE_TOKEN` aux Preview sans besoin opérationnel documenté et revue de ses droits.

La clé `SUPABASE_SERVICE_ROLE_KEY` ne doit jamais être préfixée par `NEXT_PUBLIC_`, livrée au navigateur ou à l'application mobile, ni écrite dans ce dépôt.

## Garde de build

Le script `scripts/validate-supabase-deployment-target.mjs`, exécuté par le hook npm `prebuild`, bloque les builds Vercel si :
- Production ne cible pas la référence Production déclarée dans le script ;
- Preview ne fournit pas `UNIVIA_STAGING_SUPABASE_PROJECT_REF` ;
- Preview cible le projet Production ou une URL différente de la référence staging ;
- une variable publique/serveur nécessaire manque.

En local et dans GitHub Actions, la vérification de cible Vercel est ignorée. Cela ne remplace pas la validation des variables par l'application ni les contrôles RLS/API.

## État du schéma et des migrations : blocage à résoudre avant le staging fonctionnel

Le projet `univia-staging` est neuf et son schéma métier n'a pas encore été initialisé. Le dépôt contient 14 fichiers SQL dans `supabase/migrations/`, alors que l'historique distant Production consulté le 29 novembre 2026 expose 8 versions. Le schéma Production contient déjà les 14 tables publiques actuelles avec RLS activé, mais ce fait ne prouve pas que les fichiers SQL locaux constituent une séquence rejouable depuis une base vide.

**Ne pas lancer `supabase db push`, `supabase db reset --linked`, ni appliquer manuellement les migrations distantes pour contourner cette différence.** Ne pas marquer une migration comme appliquée sans preuve que le schéma staging correspond exactement.

La réconciliation doit être menée dans le périmètre de l'issue #157 : comparer le DDL réel, l'historique distant et les fichiers versionnés, puis établir une baseline vérifiable et un ordre de migrations reproductible. Ne pas copier les données Production pour fabriquer staging.

## Données et comptes de test

Aucune fixture, donnée métier, école fictive ou compte Auth n'a été créé dans ce projet. Les fixtures doivent être déterministes, synthétiques et réinitialisables. Utiliser deux établissements fictifs, des adresses e-mail sous un domaine réservé tel que `.invalid`, et des mots de passe générés/stockés hors Git. Ne jamais utiliser de vrais identifiants, photos ou données d'élèves.

La seed SQL ne doit contenir que les données métier synthétiques. La création de comptes Auth doit être effectuée séparément par un outil serveur contrôlé, idempotent et limité au projet staging, après réconciliation du schéma et validation de la stratégie de rôles. La seed doit être testée par une réinitialisation complète sur une base jetable avant toute utilisation partagée.

## Suite des opérations

1. Ajouter la clé secrète/service-role de staging dans Vercel Preview uniquement.
2. Réconcilier le schéma et l'historique selon l'issue #157 ; ne jamais exporter les lignes personnelles Production.
3. Appliquer uniquement les migrations validées au projet staging.
4. Ajouter les fixtures synthétiques des deux établissements et les comptes Auth fictifs avec un processus idempotent.
5. Exécuter les assertions SQL, les tests de comptes/rôles et les tests négatifs d'isolation inter-écoles.
6. Vérifier par test automatisé que l'URL utilisée en Preview n'est jamais celle de Production.

## Vérifications

- Test unitaire du garde : `node --experimental-strip-types --test tests/supabase-deployment-target.test.ts`
- Suite du dépôt : `npm test`
- Les contrôles SQL de `supabase/tests/` ne sont concluants qu'après exécution contre le projet staging identifié et actif.
