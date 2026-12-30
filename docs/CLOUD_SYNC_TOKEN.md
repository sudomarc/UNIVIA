# Jeton de synchronisation par école (#644)

## Principe

Chaque serveur local pousse sa projection **lecture seule** (événements +
projection familles) vers `POST https://univiaschool.vercel.app/api/cloud-sync/ingest`
avec un jeton propre à l'école/installation :
`univia_sync_<tokenId>.<secret 256 bits>`.

- Le cloud ne conserve qu'un **hash salé** (`univia_school_sync_tokens`) ;
  le jeton en clair est montré **une seule fois** à l'émission et n'est
  jamais renvoyé, journalisé ou stocké côté cloud.
- Aucune clé Supabase (`anon`, `service_role`, secret) n'est embarquée
  dans Windows, le client, la PWA ou une variable `NEXT_PUBLIC_*`. Le
  jeton ne donne accès qu'à l'ingestion de sa propre école ; la RPC
  `univia_ingest_events` reste réservée à `service_role` côté serveur.
- Liaison stricte au `schoolId`, bornes de schéma/taille (100 événements,
  5 000 élèves de projection, corps ≤ 2 Mio), idempotence par `eventId`,
  refus inter-tenant (un événement d'une autre école n'est ni réassigné
  ni accusé), accusés partiels et reprise gérés par l'outbox locale.
- Le cloud ne réécrit jamais la base locale : aucun pull, aucune mutation
  cloud → école.

## Émission (Super Admin plateforme)

Après activation d'une licence valide (registre `univia_licence_registry`
actif et non révoqué, vérifié par la RPC) :

```http
POST /api/platform/schools/{schoolId}/sync-token
{ "installationId": "<uuid installation>", "ttlDays": 365 }
→ 201 { tokenId, token (affichage unique), expiresAt, syncUrl }
GET    /api/platform/schools/{schoolId}/sync-token   → métadonnées seulement
POST   .../sync-token { "rotate": true }             → rotation atomique
DELETE .../sync-token { "tokenId": "..." }           → révocation immédiate
```

Rôle plateforme `dev` (Super Admin) uniquement. Transmettre le jeton à
l'école par un canal sûr ; la Direction le configure dans l'interface du
serveur local (carte Direction → jeton de synchronisation), ou au setup
Windows (champ facultatif), ou dans `install.json` du serveur dédié. Il
est stocké dans le coffre local `cloud-sync.json` (0600) ou
l'environnement du service — jamais dans le navigateur/localStorage/logs.
Le bouton « Tester la liaison » envoie un lot vide (aucune donnée métier).
La sync quotidienne planifiée et le bouton manuel utilisent ensuite ce
jeton ; l'état (configuré, origine, tokenId public) est visible dans le
statut Direction, sans secret.

## Rotation / révocation

- Rotation : émettre avec `rotate: true` (anciens jetons actifs révoqués
  dans la même transaction), configurer le nouveau jeton côté école,
  tester la liaison, lancer une sync manuelle.
- Révocation : `DELETE` ci-dessus ; l'ingestion refuse ensuite le jeton
  (401 générique, indiscernable d'un jeton inconnu ou d'une autre école).
- Expiration par défaut 365 jours (max 400) : renouveler avant échéance.
- Audit : `univia_sync_token_audit` (issued/rotated/revoked).

## Migration et blocage Production (2026-12-30)

Migration préparée : `supabase/migrations/20270105000000_school_sync_tokens.sql`
(à appliquer après `20261231000200_cloud_projection.sql`). Elle est
prouvée localement sur PostgreSQL éphémère (PGlite) avec deux écoles :
émission, ingestion idempotente, inter-tenant refusé, rotation,
révocation, audit, ACL `anon`/`authenticated` sans accès, licence
révoquée refusée.

**Non appliquée en Production** : jeton Supabase expiré et règle
« aucune mutation Production sans sauvegarde vérifiée, rollback et
autorisation dédiée ». Reste à Patrick : nouveau jeton Supabase scopé
(flux sécurisé, jamais en chat), sauvegarde vérifiée, application des
migrations en attente dans l'ordre, déploiement manuel de l'app, puis
émission du premier jeton d'école et test de liaison réel.
