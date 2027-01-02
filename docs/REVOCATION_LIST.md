# Liste signée de révocation des licences (#646)

## Principe

La révocation après émission est portée par un jeton signé Ed25519
`UNIVIA-REV1.<payload>.<signature>`, public et distribuable. Seule la clé
**publique** est embarquée dans le setup Web, le shell Windows et le serveur
local. La clé privée d'émission reste dans l'administration Carbone ; elle
n'entre jamais dans ce dépôt, un binaire client ou une variable publique.

Payload signé :

```json
{
  "issuer": "univia",
  "version": 1,
  "sequence": 12,
  "issuedAt": "2026-12-30T00:00:00.000Z",
  "expiresAt": "2027-01-29T00:00:00.000Z",
  "revokedLicenseIds": ["lic-..."]
}
```

Règles vérifiées par tous les clients (`src/lib/desktop-onboarding.ts`) :

- signature Ed25519 valide sous une clé publique de confiance ;
- `sequence` strictement croissante à chaque publication ;
- validité maximale 45 jours, `expiresAt` futur, `issuedAt` non futur ;
- anti-rollback : séquence ou `issuedAt` qui recule par rapport à la
  dernière copie vérifiée = refus ; même séquence avec un autre contenu =
  refus ;
- identifiants révoqués uniques, bornés (10 000 maximum).

## Distribution

- Source officielle : l'administration Carbone signe la liste à la demande
  (`GET https://admin.carbone-tech.online/api/licence/revocation-list`,
  séquence croissante dès que le contenu change, validité 30 jours).
  La route UNIVIA la récupère et revérifie la signature avant de servir.
  La variable **serveur** Vercel `UNIVIA_REVOCATION_LIST_TOKEN`
  (jamais `NEXT_PUBLIC_*`), si elle est posée et valide, reste prioritaire ;
  `UNIVIA_REVOCATION_LIST_URL` surcharge l'URL admin (HTTPS obligatoire).
- Endpoint public : `GET https://univiaschool.vercel.app/api/license/revocation`
  → `{ token, sequence, issuedAt, expiresAt }`, ETag par séquence, cache
  HTTP 5 minutes. Liste absente/invalide/expirée : `503`, jamais une liste
  vide silencieuse.
- Setup Web : récupération à l'activation et au provisioning, copie
  vérifiée en cache navigateur (revérifiée à chaque lecture). Sans liste
  fraîche vérifiable, l'activation est refusée explicitement.
- Serveur local : cache disque `revocation-list.json` (0600, écriture
  atomique) dans le dossier de données, graine du provisioning, refresh au
  démarrage puis toutes les 6 heures (`UNIVIA_REVOCATION_RECHECK_HOURS`,
  1–24 ; URL surchargeable par `UNIVIA_REVOCATION_LIST_URL` pour les tests).
  État visible (séquence, fraîcheur, dernier contrôle) dans la santé
  détaillée et `/api/local/status`, sans exposer les identifiants révoqués.
- Serveur dédié : `setup-dedicated-server.ps1` récupère la liste officielle
  avant de vérifier la licence et la stocke dans `install.json`.

## Politique hors ligne (explicite)

Une copie vérifiée reste utilisable jusqu'à son expiration signée
(≤ 45 jours). Passé ce délai sans rafraîchissement réussi :

- serveur local : passage en **lecture seule** (données préservées,
  consultations possibles), retour automatique aux écritures dès qu'une
  liste fraîche est récupérée ;
- setup : nouvelle activation refusée jusqu'au retour d'une liste fraîche ;
- une licence présente dans la liste est `revoked` immédiatement, y
  compris lors d'un recheck périodique sans redémarrage.

## Publication (administration Carbone)

1. Révoquer la licence dans l'administration (source de vérité) : la liste
   signée servie par l'admin inclut aussitôt l'identifiant, séquence + 1.
2. Rien à publier à la main : la route UNIVIA récupère la liste admin à
   chaque demande (cache HTTP 5 minutes) et revérifie la signature.
3. Vérifier `GET /api/license/revocation` : séquence attendue, ETag,
   dates. Vérifier un setup et un serveur local (statut de révocation).
   Historique : sans cette récupération, la variable Vercel jamais posée
   faisait répondre 503 et bloquait toute activation (2027-01-02).

## Rotation de clé

La rotation se fait par release : ajouter la nouvelle clé publique à
`UNIVIA_LICENSE_PUBLIC_KEYS_B64URL`, publier les listes signées par la
nouvelle clé pendant la transition (les deux clés sont acceptées), puis
retirer l'ancienne clé dans une release ultérieure. Les licences signées
par l'ancienne clé doivent être réémises avant le retrait.
