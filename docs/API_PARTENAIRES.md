# API partenaires et webhooks — contrat (#435)

État honnête : socle livré en code, **aucune intégration externe active**.
Moodle/LMS, paiement, SMS et Mobile Money ne sont pas disponibles tant
qu'un cas d'usage, un propriétaire, un contrat de données, des critères
de désactivation et un test sandbox ne sont pas validés par
l'établissement. Aucune API marchande n'est supposée exister.

## Endpoints réellement implémentés

- `GET /api/schools/[slug]/partner-integrations` — Direction/Admin du
  tenant ; liste les clés (préfixe seulement) et abonnements webhook.
- `POST /api/schools/[slug]/partner-integrations`
  - `{ "kind": "api_key", "name": "...", "scopes": ["students:read"] }`
    → secret affiché une seule fois, stocké haché SHA-256.
  - `{ "kind": "webhook_subscription", "url": "https://…",
    "event_types": ["candidate.decision_published"] }`
    → abonnement créé **désactivé**, secret affiché une seule fois.

Repli `503 fonctionnalite_non_deployee` tant que la migration
`20261227000025` n'est pas appliquée en Production (autorisation #130).

## Scopes minimaux

`students:read`, `enrollments:read`, `attendance:read`,
`catalogue:read`, `webhooks:manage`. Une clé ne vaut que pour son
établissement, ses scopes et sa fenêtre de validité ; révocation et
expiration sont vérifiées côté serveur.

## Webhooks

- Événements : catalogue fermé de `src/lib/notification-events.ts`.
- Signature HMAC-SHA256 horodatée `t=<unix>,v1=<hex>`, fenêtre de
  rejeu 300 s, comparaison en temps constant.
- Livraison idempotente par `(abonnement, event_id)`, retries bornés
  avec backoff plafonné, historique des tentatives.
- URL HTTPS uniquement ; les IP privées reconnues, l'espace partagé
  RFC 6598 et les suffixes locaux
  (`.localhost`, `.local`, `.internal`, `.lan`, `.home.arpa`) sont refusés.
  Ce contrôle n'effectue pas de résolution DNS : toute future livraison devra
  aussi refuser les résolutions non publiques et les redirections.
- Activation bloquée sans coffre de secrets serveur et contrat
  d'intégration complet testé en sandbox.

## Correspondances externes (LMS)

Aucune fusion automatique de personnes ambiguës : un identifiant
externe déjà lié à un autre utilisateur est un conflit à arbitrer.
