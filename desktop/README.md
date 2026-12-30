# Serveur local UNIVIA (local-first)

Source de vérité métier de l'école en mode local. Le serveur autonome reste un composant séparé du client de bureau Tauri : il peut être lancé sur le poste hôte ou un serveur dédié après configuration explicite.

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
| `local-server.ts` | HTTP(S) : UI de service local, `/api/auth/context`, routes métier, santé minimale publique, CORS allowlist, rate-limit, arrêt borné |
| `ui/index.html` | Interface autonome du serveur local, également servie aux postes LAN ; ce n'est pas l'interface principale du client Tauri |

## Lancer

Node.js 22+ requis (`node:sqlite`). Voir `docs/INSTALLATION-WINDOWS.md` pour le guide de test et le déploiement local.

```bash
UNIVIA_LOCAL_DATA_DIR=/var/lib/univia \\
UNIVIA_SCHOOL_ID=school-alpha \\
UNIVIA_SCHOOL_NAME="Institut Alpha" \\
UNIVIA_LOCAL_PORT=47821 \\
UNIVIA_TLS_CERT_FILE=/etc/univia/tls/server.crt \\
UNIVIA_TLS_KEY_FILE=/etc/univia/tls/server.key \\
UNIVIA_SETUP_TOKEN=code-affiche-a-linstallateur \\
npm run desktop:local-server
```

Sans TLS, le serveur refuse le LAN : seul `UNIVIA_ALLOW_INSECURE_LOOPBACK=1` (127.0.0.1, test sur le poste) est accepté. Santé publique minimale : `GET /.well-known/univia/health` (statut + protocole ; l'identité de l'école n'est révélée qu'en loopback ou avec `x-univia-setup-token`).

## Limites assumées

Le client Tauri ouvre le setup Web officiel mais ne provisionne pas encore le serveur local sur le PC courant ni sur un serveur dédié. L'installeur de serveur local, la configuration TLS/LAN sur Windows réel et le jeton cloud par établissement restent à valider avant toute ouverture aux écoles.
