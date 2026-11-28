# Comptabilité

> **État du code (branche de travail)** : consultation du grand livre, export CSV, impression et saisie des dépenses sont disponibles dans l'interface et les API.
>
> **État observé dans le projet Supabase connecté `univia` au 28 novembre 2026** : la table `expenses` existe, RLS est activé, aucun droit `anon` n'est accordé et la table était vide lors du contrôle en lecture seule. Les tables financières sont présentes dans la base mais leurs migrations de création ne figurent pas dans l'historique Supabase consulté ; réconcilier cette dérive de schéma avant toute reconstruction ou déploiement.
>
> **Limite multi-écoles** : ce module legacy ne contient pas de `school_id`. Il ne doit pas être utilisé comme module comptable des nouveaux comptes tenant ; ceux-ci utilisent `/api/schools/<slug>/accounting/...`.

## Objectif

Suivre les flux financiers simples d'un établissement : les recettes viennent des règlements de frais de scolarité, les dépenses sont saisies par la direction et le solde est calculé à la lecture. Les montants sont des entiers en GNF.

## Données

```text
expenses
  id            uuid
  libelle       text
  categorie     text        -- salaires | fournitures | entretien | transport
                              -- energie | loyer | autre
  montant_gnf   integer     -- > 0
  date_depense  date
  note          text null
  created_at    timestamptz
```

Les recettes sont les lignes de `payments` du module Scolarité. Aucun moyen de paiement, coordonnées bancaires, justificatif numérisé ou numéro de carte n'est conservé.

## API

- `GET /api/comptabilite?from=...&to=...` : grand livre et synthèse.
- `POST /api/comptabilite/depense` : saisir une dépense.
- `GET /api/comptabilite/export?from=...&to=...` : export CSV.
- La saisie vérifie le libellé, la catégorie autorisée, le montant entier positif, la date ISO et limite les notes.

## Calcul

- Recettes = somme des paiements sur la période inclusive.
- Dépenses = somme des dépenses sur la période inclusive.
- Solde = recettes moins dépenses ; un solde négatif est explicitement présenté comme un déficit.
- Les dépenses sont agrégées par catégorie et triées par montant décroissant.

## Sécurité observée

Dans le projet Supabase connecté, la policy sur `expenses` utilise `private.is_operational_user()`, fondée sur le rôle actif dans `app_user_roles`. Les privilèges `anon` de lecture/écriture sont absents ; RLS est activé. Cela décrit le schéma legacy vérifié, pas les futures policies des écoles.

Les routes legacy protègent l'accès avec la session d'application puis RLS. Les nouveaux comptes tenant ne doivent utiliser que les endpoints comptables tenant, où le rôle comptable et le `school_id` sont vérifiés.

## Limites restantes

- Pas de comptabilité en partie double, TVA, rapprochement bancaire ou paie détaillée.
- Pas de pièce jointe ni de justificatif numérisé.
- Pas de modification/suppression libre d'une dépense ; les corrections doivent être traçables.
- Pas de rattachement multi-écoles sur cette route legacy.
- Les données réelles de la table étaient absentes lors du contrôle du 28 novembre 2026 ; les parcours doivent être testés avec des données fictives avant mise en production.
