# Serveur local UNIVIA (local-first)

Le serveur autonome héberge la source de vérité métier de l'établissement en mode Local. Il est maintenant empaqueté comme binaire Node SEA pour le client Windows ; le client le démarre uniquement après le choix explicite **Local → Cet ordinateur** et la vérification de la licence.

| Module | Rôle |
| --- | --- |
| `local-store.ts` | SQLite WAL `synchronous=FULL`, schéma versionné, outbox transactionnelle, backoff + dead-letter |
| `sync-worker.ts` | Push idempotent, accusé strict, reprise après interruption, refus des accusés étrangers ou dupliqués |
| `cloud-sink.ts` | Connecteur HTTPS de projection lecture seule, jeton par école (#644) |
| `cloud-sync-config.ts` | Coffre local 0600 du jeton de synchronisation, statut sans secret (#644) |
| `revocation-cache.ts` | Cache disque vérifié de la liste signée de révocation, anti-rollback, refresh périodique (#646) |
| `local-auth.ts` | Comptes par rôle liés à l'école, scrypt, sessions hachées, verrouillage |
| `local-app.ts` | Métier : candidatures, étudiants, paiements, présence, notes |
| `backup.ts` | Sauvegarde quotidienne vérifiée et restauration avec copie de sécurité |
| `journal.ts` | Journal JSONL rotatif, secrets masqués |
| `scheduler.ts` | Sync + sauvegarde quotidiennes planifiées dans le processus serveur |
| `local-server.ts` | HTTP(S), routes métier, auth, santé minimale, CORS allowlist, rate-limit |
| `ui/index.html` | Interface autonome du serveur local servie aux postes LAN ; distincte du client Tauri |
| `ui/offline.html` | Shell de configuration hors ligne bundlé, parité setup Web (#639) |
| `local-config.ts` | Configuration fichier `install.json` du service autonome (#639) |
| `source-migration.ts` | Paquet de migration explicite entre sources de vérité, manifeste SHA-256 (#639) |

## Lancer pour développement

Node.js 22+ requis (`node:sqlite`) :

```bash
UNIVIA_LOCAL_DATA_DIR=/var/lib/univia \
UNIVIA_SCHOOL_ID=school-alpha \
UNIVIA_SCHOOL_NAME="Institut Alpha" \
UNIVIA_LOCAL_PORT=47821 \
UNIVIA_TLS_CERT_FILE=/etc/univia/tls/server.crt \
UNIVIA_TLS_KEY_FILE=/etc/univia/tls/server.key \
UNIVIA_SETUP_TOKEN=code-affiche-a-linstallateur \
UNIVIA_CORS_ORIGINS=https://univiaschool.vercel.app \
UNIVIA_LICENSE_TOKEN=UNIVIA1... \
npm run desktop:local-server
```

Sans TLS, le serveur refuse le LAN : seul `UNIVIA_ALLOW_INSECURE_LOOPBACK=1` sur 127.0.0.1 est accepté pour les tests. En Windows, le sidecar peut utiliser PFX via `UNIVIA_TLS_PFX_FILE`, `UNIVIA_TLS_PFX_PASSPHRASE` et le certificat racine public via `UNIVIA_TLS_CA_FILE`.

## Développement Tauri

Le shell utilise `http://localhost:3000/setup` comme origine de développement. Lancer `npm run dev` puis `npx tauri dev` dans un second terminal. Le build distribué ouvre le setup hébergé et la règle `remote.urls` n’accorde les commandes natives qu’à cette route.

## Déploiement

- Le client Windows réutilise la base historique `%APPDATA%\\com.carbone.univia\\univia.sqlite` et refuse l’ouverture si le `school_id` ne correspond pas à la licence. Le serveur local peut fonctionner hors Internet ; le shell Tauri continue toutefois de charger le setup hébergé à chaque lancement.
- Le client Windows peut initialiser un serveur sur le PC courant, générer le certificat TLS pour un nom DNS choisi, protéger le dossier de données, créer le premier compte Direction et démarrer le binaire serveur.
- L'application relance ce serveur lors de son prochain démarrage si le profil Local/Cet ordinateur reste sélectionné. Le démarrage autonome sans session s'installe explicitement (bouton setup ou `install-univia-service.ps1`, tâche système au boot).
- Pour un serveur dédié déjà existant, l'assistant sait rejoindre une installation HTTPS existante ; le paquet dédié propose le service autonome au boot.
- Les autres postes doivent faire confiance au certificat racine public ; ne distribuez jamais le PFX ni sa passphrase.

## Limites de livraison

Le jeton cloud par école est livré en code (#644, `docs/CLOUD_SYNC_TOKEN.md`) mais la migration Production n'est pas appliquée (jeton Supabase expiré) : aucun push Cloud réel avant application + déploiement manuel. Aucune clé `service_role`/secret Supabase ne doit être embarquée. Build MSI/NSIS, installation Windows et accès LAN réel ne sont pas encore vérifiés sur machine Windows.
