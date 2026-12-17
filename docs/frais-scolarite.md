# Frais de scolarité

> **État du code — 30 novembre 2026** : les écrans Scolarité, les routes historiques et les routes tenant-scoped sont présents. Le test `tests/dashboard-navigation.test.ts` confirme que la vue `scolarite` est activée dans le code. Cela ne constitue pas une preuve de recette de bout en bout.
>
> **État Supabase Production vérifié en lecture seule — 2 décembre 2026** : `public.fees` et `public.payments` possèdent `school_id` et RLS est activé. Les policies actives `payments` autorisent encore `private.is_platform_admin()` ainsi que `director`, `admin` et `accountant` ; cela contredit la matrice cible qui réserve les détails financiers individuels à la Comptabilité. Les privilèges effectifs `authenticated` incluent encore TRUNCATE, REFERENCES, TRIGGER et MAINTAIN sur `payments`. Aucune ligne de paiement n'a été lue pendant cette vérification.
>
> **Historique de migration** : les fichiers `2026-11-16_frais_scolarite.sql` et `2026-11-16_depenses.sql` ne figurent pas dans l'historique des migrations Production consulté. Les objets et données présents ne prouvent pas leur provenance. Cette dérive reste suivie dans #157 ; ne pas réparer l'historique ni rejouer les scripts sans revue.
>
> **Réserve de sécurité** : l'audit ACL a relevé `TRUNCATE`, `REFERENCES`, `TRIGGER` et `MAINTAIN` accordés directement à `authenticated` sur les tables métier, dont `fees` et `payments`. RLS ne neutralise pas `TRUNCATE`. Le correctif est suivi dans #163 et n'a pas été appliqué sur Production.


> **Cible de permissions dans le code** : `finance_read` donne des indicateurs agrégés à Direction/Administration/Comptabilité ; `student_finance_read` réserve les détails individuels à la Comptabilité ; `finance_write` réserve les écritures à la Comptabilité. Les migrations RLS correctives #304/#309 ne sont pas appliquées en Production. PR #323 vérifie leur comportement sur PostgreSQL synthétique ; elle ne vaut pas déploiement.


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
- Doublon : même élève, frais, montant et date ; confirmation explicite requise avant persistance (409 sans `confirm_duplicate`).
- Validation comptable (#302) : tout paiement démarre `pending` et ne compte dans les encaissés/soldes/exports qu'après validation explicite par la comptabilité (`PATCH /api/schools/[slug]/accounting/payments/[id]/validation`, rejet motivé obligatoire). Les paiements historiques sont `legacy` : comptés, mais sans reçu avant revue. Le reçu PDF (`GET .../payments/[id]/receipt`) n'est émis que pour un paiement `validated`, avec référence unique et empreinte conservées au registre `payment_receipts`.
- Les paiements ne doivent jamais être acceptés pour un frais d'une autre classe que celle de l'élève.

## Limites restantes

- Pas de modification, archivage ou suppression des frais dans l'interface.
- Pas de remboursement ni d'annulation de paiement ; toute correction nécessite un processus d'audit explicite.
- Pas de gestion individuelle des bourses/remises dans la V1.
- Pas de rattachement multi-écoles dans les routes legacy ; les workflows tenant utilisent les endpoints propres à chaque école.
- La présence de tables en base ne prouve pas qu'elles proviennent des migrations versionnées du dépôt. Avant de reconstruire un environnement, il faut réconcilier le schéma réel avec les migrations suivies dans Git.

## Tests à exécuter

`npm test` doit couvrir l'agrégation par année et par `fee_id`, les règlements partiels, les doublons, les trop-perçus et les refus d'association élève/frais incohérente. La CI doit utiliser des fixtures synthétiques et des mocks ; aucun projet Supabase distant non productif n'est autorisé et aucune écriture de test ne doit être faite dans Production. Les contrôles post-déploiement autorisés sont strictement non destructifs.
