# Serveur local UNIVIA (local-first)

Source de vérité de l'école en mode local. Intègre les fonctions prouvées du
prototype Windows (6 rôles, files inter-rôles, sauvegarde/restauration, sync
idempotente) **sans doublon** : une seule outbox (`local-store.ts`), une seule
licence (Ed25519, `src/lib/desktop-onboarding.ts`), aucun PIN/compte de démo,
aucune donnée seedée.

| Module | Rôle |
| --- | --- |
| `local-store.ts` | SQLite WAL `synchronous=FULL`, schéma versionné, outbox transactionnelle, backoff + dead-letter, conflit de payload détecté |
| `sync-worker.ts` | Push idempotent, accusé strict (dupliqué/étranger rejeté), restant réel, anti-concurrence |
| `cloud-sink.ts` | Connecteur cloud HTTPS lecture seule, jeton par école (environnement) |
| `local-auth.ts` | Comptes par rôle liés à l'école, scrypt, sessions hachées, verrouillage |
| `local-app.ts` | Métier : candidatures, étudiants, paiements, présence, notes ; écriture + file + événement en une transaction |
| `backup.ts` | Sauvegarde quotidienne vérifiée (rétention 30), restauration avec copie de sécurité |
| `journal.ts` | Journal JSONL rotatif, secrets masqués |
| `scheduler.ts` | Sync + sauvegarde quotidiennes planifiées, sans chevauchement |
| `local-server.ts` | HTTP(S) : UI bundlée, `/api/auth/context`, routes métier, santé minimale publique, CORS allowlist, rate-limit, arrêt borné |
| `ui/index.html` | Interface locale bundlée (Tauri + navigateur LAN), aucun contenu distant |

## Lancer

Node.js 22+ requis (`node:sqlite`). Voir `docs/INSTALLATION-WINDOWS.md`
pour le guide complet (test, LAN/TLS, installeur, restauration).

```bash
UNIVIA_LOCAL_DATA_DIR=/var/lib/univia \
UNIVIA_SCHOOL_ID=school-alpha \
UNIVIA_SCHOOL_NAME="Institut Alpha" \
UNIVIA_LOCAL_PORT=47821 \
UNIVIA_TLS_CERT_FILE=/etc/univia/tls/server.crt \
UNIVIA_TLS_KEY_FILE=/etc/univia/tls/server.key \
UNIVIA_SETUP_TOKEN=code-affiche-a-linstallateur \
npm run desktop:local-server
```

Sans TLS, le serveur refuse le LAN : seul `UNIVIA_ALLOW_INSECURE_LOOPBACK=1`
(127.0.0.1, test sur le poste) est accepté. Santé publique minimale :
`GET /.well-known/univia/health` (statut + protocole ; l'identité de
l'école n'est révélée qu'en loopback ou avec `x-univia-setup-token`).

## Limites assumées

Installeur Windows jamais compilé/installé à ce jour (voir guide, section
« Ce qui reste à prouver ») ; updater préparé sans clé publique réelle ;
pas de certificat Authenticode ; le jeton cloud par école et l'endpoint de
projection doivent être provisionnés côté UNIVIA avant ouverture aux écoles.
