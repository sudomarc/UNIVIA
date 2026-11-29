# Environnement Supabase staging — UNIVIA

## État et objectif

Cet environnement est réservé aux tests d'intégration, aux migrations multi-écoles et aux tests d'isolation. Il ne doit contenir aucune donnée réelle d'élève, aucun compte réel et aucun secret de Production.

| Environnement | Projet Supabase | Référence |
|---|---|---|
| Production | `univia` | `hdfefhltqyxiqnuruhlp` |
| Staging | À renseigner après provisionnement autorisé | À renseigner après provisionnement autorisé |

L'identifiant de projet et l'URL Supabase ne sont pas des secrets. Les clés API, mots de passe de base de données et jetons restent dans le gestionnaire de secrets/Vercel.

## Variables Vercel

Les variables Supabase utilisées par l'application doivent être séparées par environnement :

| Variable | Production | Preview |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | URL du projet Production uniquement | URL du projet staging uniquement |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Clé publique Production | Clé publique staging |
| `SUPABASE_SERVICE_ROLE_KEY` | Clé privilégiée Production, secret serveur | Clé privilégiée staging, secret serveur |
| `UNIVIA_STAGING_SUPABASE_PROJECT_REF` | Non requise | Référence staging, non secrète |

Ne jamais configurer la même variable Supabase avec une cible `production` et `preview`. Ne pas ajouter `SUPABASE_TOKEN` aux Preview sans besoin opérationnel documenté et revue de ses droits.

La clé `SUPABASE_SERVICE_ROLE_KEY` ne doit jamais être préfixée par `NEXT_PUBLIC_`, livrée au navigateur ou à l'application mobile, ni écrite dans ce dépôt.

## Garde de build

Le script `scripts/validate-supabase-deployment-target.mjs`, exécuté par le hook npm `prebuild`, bloque les builds Vercel si :
- Production ne cible pas la référence Production déclarée dans le script ;
- Preview ne fournit pas `UNIVIA_STAGING_SUPABASE_PROJECT_REF` ;
- Preview cible le projet Production ou une URL différente de la référence staging ;
- une variable publique/serveur nécessaire manque.

En local et dans GitHub Actions, la vérification de cible Vercel est ignorée. Cela ne remplace pas la validation des variables par l'application ni les contrôles RLS/API.

## État des migrations : blocage à résoudre avant le staging fonctionnel

Le dépôt contient 14 fichiers SQL dans `supabase/migrations/`, alors que l'historique distant consulté le 29 novembre 2026 expose 8 versions. Le schéma Production contient déjà les 14 tables publiques actuelles avec RLS activé, mais ce fait ne prouve pas que les fichiers SQL locaux constituent une séquence rejouable depuis une base vide.

**Ne pas lancer `supabase db push`, `supabase db reset --linked`, ni appliquer manuellement les migrations distantes pour contourner cette différence.** Ne pas marquer une migration comme appliquée sans preuve que le schéma staging correspond exactement.

La réconciliation doit être menée dans le périmètre de l'issue #157 : comparer le DDL réel, l'historique distant et les fichiers versionnés, puis établir une baseline vérifiable et un ordre de migrations reproductible. Ne pas copier les données Production pour fabriquer staging.

## Données et comptes de test

Les fixtures doivent être déterministes, synthétiques et réinitialisables. Utiliser deux établissements fictifs, des adresses e-mail sous un domaine réservé tel que `.invalid`, et des mots de passe générés/stockés hors Git. Ne jamais utiliser de vrais identifiants, photos ou données d'élèves.

La seed SQL ne doit contenir que les données métier synthétiques. La création de comptes Auth doit être effectuée séparément par un outil serveur contrôlé, idempotent et limité au projet staging, après réconciliation du schéma et validation de la stratégie de rôles. La seed doit être testée par une réinitialisation complète sur une base jetable avant toute utilisation partagée.

## Procédure après autorisation du projet

1. Créer un projet Supabase distinct dans l'organisation explicitement confirmée et dans une région documentée.
2. Attendre l'état `ACTIVE_HEALTHY`, puis relever l'URL et la référence non secrètes.
3. Réconcilier le schéma et l'historique selon #157 ; ne jamais exporter les lignes personnelles Production.
4. Appliquer uniquement les migrations validées au projet staging.
5. Ajouter les valeurs staging dans les variables Vercel Preview par le gestionnaire de secrets, sans les communiquer dans GitHub ou dans les logs.
6. Exécuter les assertions SQL, les tests de comptes/roles et les tests négatifs d'isolation inter-écoles.
7. Vérifier par test automatisé que l'URL utilisée en Preview n'est jamais celle de Production.

## Vérifications

- Test unitaire du garde : `node --experimental-strip-types --test tests/supabase-deployment-target.test.ts`
- Suite du dépôt : `npm test`
- Les contrôles SQL de `supabase/tests/` ne sont concluants qu'après exécution contre le projet staging identifié et actif.
