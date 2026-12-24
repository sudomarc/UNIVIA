# Service local UNIVIA

Ce dossier contient le premier composant exécutable du mode établissement :

- `local-store.ts` ouvre une base SQLite locale en mode WAL ;
- `sync-worker.ts` traite une outbox transactionnelle, rejouable et idempotente ;
- `local-server.ts` expose uniquement le diagnostic d'identité du serveur local.

Le service ne reçoit pas encore les routes métier Next.js et aucun connecteur
cloud n'est configuré dans ce lot. Il ne faut donc pas annoncer ce dossier
comme un installateur Windows ou comme un serveur UNIVIA complet.

## Lancer le diagnostic local

Node.js 22 est requis pour `node:sqlite`. La configuration doit être fournie
par l'environnement du processus :

```bash
UNIVIA_LOCAL_DATA_DIR=/var/lib/univia \
UNIVIA_SCHOOL_ID=school-alpha \
UNIVIA_SCHOOL_NAME="Institut Alpha" \
UNIVIA_LOCAL_PORT=47821 \
UNIVIA_TLS_CERT_FILE=/etc/univia/tls/server.crt \
UNIVIA_TLS_KEY_FILE=/etc/univia/tls/server.key \
npm run desktop:local-server
```

Le certificat TLS et sa clé restent hors du dépôt. Le point de santé est :
`GET /.well-known/univia/health`.

Le prochain lot doit fournir l'installation isolée, la création/rotation des
certificats, les routes métier locales et l'adaptateur cloud authentifié par
établissement. Tant que ces éléments ne sont pas validés, le serveur n'est pas
prêt à être installé dans un établissement.
