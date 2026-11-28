# Frais de scolarité

> **État du code (branche de travail)** : consultation, création des frais, saisie des règlements, historique et export CSV sont disponibles dans l'interface et les API.
>
> **État observé dans le projet Supabase connecté `univia` au 28 novembre 2026** : les tables `fees` et `payments` existent, RLS est activé, les accès `anon` sont refusés et aucune ligne n'était présente lors du contrôle en lecture seule. Les migrations d'origine de ces tables ne figurent pas dans l'historique Supabase consulté ; le mode de création du schéma doit donc être réconcilié avant une nouvelle livraison de base.
>
> **Limite multi-écoles** : ce module legacy ne possède pas encore de colonne `school_id` dans la base connectée. Il est destiné aux comptes legacy ADMIN/DEV et ne doit pas remplacer les endpoints tenant `/api/schools/<slug>/...`.

## Objectif

Suivre les frais par classe et année scolaire : montant attendu, paiements imputés à un frais précis, solde et historique. Les montants sont des entiers en GNF. Aucun numéro de carte bancaire, coordonnées bancaires ou pièce d'identité n'est stocké.

## Données

```text
fees
  id              uuid
  classe_id       uuid -> classes(id)
  libelle         text
  annee_scolaire  text       -- AAAA-AAAA, deux années consécutives
  montant_gnf     integer    -- > 0
  echeance        date null

payments
  id              uuid
  student_id      uuid -> students(id)
  fee_id          uuid -> fees(id)
  montant_gnf     integer    -- > 0
  recu_le          date
  note             text null
```

Les paiements sont attribués au couple élève/frais. Le calcul par année n'additionne que les paiements rattachés aux frais de l'année sélectionnée ; un paiement lié à un frais d'une autre classe est ignoré dans l'agrégation et refusé à la création.

## API

- `GET /api/scolarite` : synthèse par élève ; filtres `classe`, `statut` et `annee_scolaire`.
- `GET /api/scolarite/frais` : liste des frais, filtrable par classe.
- `POST /api/scolarite/frais` : créer un frais pour une classe et une année.
- `GET /api/scolarite/reglements?student_id=...` : historique des règlements d'un élève (100 dernières entrées au maximum).
- `POST /api/scolarite/reglement` : enregistrer un règlement ; l'API vérifie que l'élève et le frais appartiennent à la même classe.
- `GET /api/scolarite/export` : export CSV avec filtres de classe, statut et année.

Les routes historiques protègent l'accès avec la session d'application puis RLS. La policy actuellement observée dans le projet connecté s'appuie sur `private.is_operational_user()`, qui lit le rôle actif dans `app_user_roles`. Aucun droit de lecture/écriture n'est accordé au rôle PostgreSQL `anon`.

## Calcul et règles

- Frais attendu : somme des frais de la classe pour l'année sélectionnée.
- Réglé : somme des paiements imputés à ces frais exacts pour cet élève.
- Solde : attendu moins réglé. Un solde négatif est conservé et représente un trop-perçu.
- Statut : réglé, partiel, impayé ou sans frais.
- Doublon : même élève, frais, montant et date ; il est signalé au client sans être bloqué automatiquement.
- Les paiements ne doivent jamais être acceptés pour un frais d'une autre classe que celle de l'élève.

## Limites restantes

- Pas de modification, archivage ou suppression des frais dans l'interface.
- Pas de remboursement ni d'annulation de paiement ; toute correction nécessite un processus d'audit explicite.
- Pas de gestion individuelle des bourses/remises dans la V1.
- Pas de rattachement multi-écoles dans les routes legacy ; les workflows tenant utilisent les endpoints propres à chaque école.
- La présence de tables en base ne prouve pas qu'elles proviennent des migrations versionnées du dépôt. Avant de reconstruire un environnement, il faut réconcilier le schéma réel avec les migrations suivies dans Git.

## Tests à exécuter

`npm test` doit couvrir l'agrégation par année et par `fee_id`, les règlements partiels, les doublons, les trop-perçus et les refus d'association élève/frais incohérente. Les tests d'intégration Supabase doivent être exécutés avec des comptes fictifs ADMIN et DEV dans un environnement non productif.
