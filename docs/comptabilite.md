# Comptabilité

> **État du code — 30 novembre 2026** : consultation du grand livre, export CSV, impression et saisie des dépenses sont présents dans l'interface et les API. Le test de navigation confirme que la vue `comptabilite` est activée dans le code ; cela ne vaut pas recette fonctionnelle de bout en bout.
>
> **État Supabase Production vérifié en lecture seule — 30 novembre 2026** : `public.expenses` contient 5 lignes, possède `school_id` et RLS est activé. La policy installée limite lecture et écriture à DEV plateforme, direction, administration et comptabilité dans le tenant courant.
>
> **Historique de migration** : le fichier `2026-11-16_depenses.sql` ne figure pas dans l'historique des migrations Production consulté. La présence de la table et de ses lignes ne prouve pas la provenance du schéma. Cette dérive reste suivie dans #157.
>
> **Réserve de sécurité** : l'audit ACL a relevé `TRUNCATE`, `REFERENCES`, `TRIGGER` et `MAINTAIN` accordés directement à `authenticated` sur `expenses` et les autres tables métier. RLS ne neutralise pas `TRUNCATE`. Le correctif est suivi dans #163 et n'a pas été appliqué sur Production.
>
> **Limite multi-écoles** : les routes legacy restent distinctes des API tenant-scoped `/api/schools/<slug>/accounting/...`. Les nouveaux parcours d'établissement doivent utiliser les routes tenant-scoped et leurs contrôles `finance_read` / `finance_write`, pas déduire l'appartenance depuis un slug fourni par le navigateur.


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

La policy Production `finance roles manage expenses` limite lecture et écriture aux identités DEV plateforme, director, admin et accountant, sous condition du tenant courant. Cette règle RLS ne remplace pas le contrôle des privilèges SQL de table : l'ACL excédentaire observée sur `authenticated` est suivie dans #163. Aucun changement Production n'a été appliqué pendant cet audit.

## Limites restantes

- Pas de comptabilité en partie double, TVA, rapprochement bancaire ou paie détaillée.
- Pas de pièce jointe ni de justificatif numérisé.
- Pas de modification/suppression libre d'une dépense ; les corrections doivent être traçables.
- Pas de rattachement multi-écoles sur cette route legacy.
- La table Production contenait 5 lignes au contrôle en lecture seule du 30 novembre 2026 ; aucune donnée métier n'a été lue pour ce décompte. Les parcours doivent être testés en CI avec fixtures synthétiques/mocks, sans écriture de données fictives dans Production.
