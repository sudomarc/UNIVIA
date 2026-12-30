# UNIVIA Windows — installation et premier démarrage

> **État au 2026-12-30 :** le shell Tauri est en cours d'évolution pour ouvrir le même assistant que le Web : `https://univiaschool.vercel.app/setup`. Cette première tranche ne prouve pas encore qu'un installateur Windows a été construit et installé sur un poste réel. Le premier chargement de l'assistant nécessite Internet.

## 1. Parcours du premier démarrage

1. Installer UNIVIA avec le paquet Windows (NSIS ou MSI) lorsqu'il est disponible.
2. Ouvrir UNIVIA : l'application affiche le setup officiel `/setup`.
3. Activer la licence et choisir **UNIVIA Cloud** ou **serveur local**.
4. Suivre les contrôles de disponibilité, l'authentification du compte directeur/administrateur, les vérifications et la prise en main.

Le shell Windows ne démarre plus automatiquement un serveur SQLite. Le mode ne doit pas être déduit de l'ordinateur utilisé : il est choisi dans le même assistant que sur le Web.

### Mode Cloud

- La base Cloud UNIVIA est la source de vérité.
- Aucun serveur SQLite local n'est démarré par le shell Tauri.
- Une connexion Internet est nécessaire pour l'application et pour charger le premier assistant.

### Mode serveur local — limite actuelle

- Le setup demande l'adresse HTTPS d'un serveur UNIVIA local déjà installé et vérifie son identité, son établissement et la compatibilité du protocole.
- **Cette tranche ne configure pas encore cet ordinateur comme serveur.**
- **Elle n'installe pas encore UNIVIA à distance sur un serveur dédié existant.**
- Ces deux profils de déploiement local, ainsi que le setup embarqué utilisable sans Internet, restent à implémenter et à valider avant d'annoncer un déploiement local autonome.

Ne jamais basculer automatiquement vers Cloud si le serveur local ne répond plus. Le serveur local reste la source de vérité métier en mode Local ; sa synchronisation vers Cloud est unidirectionnelle. Le Cloud ne réécrit pas les données métier locales.

## 2. Tester séparément le serveur local (développement)

Le serveur local peut être lancé manuellement pour des tests sur des données synthétiques. Node.js 22+ est requis :

```powershell
$env:UNIVIA_LOCAL_DATA_DIR = "$env:USERPROFILE\univia-data"
$env:UNIVIA_SCHOOL_ID = "ecole-test"
$env:UNIVIA_SCHOOL_NAME = "École Test"
$env:UNIVIA_ALLOW_INSECURE_LOOPBACK = "1"
$env:UNIVIA_ADMIN_USERNAME = "direction"
$env:UNIVIA_ADMIN_PASSWORD = "un-mot-de-passe-long"
npm run desktop:local-server
```

Ouvrir ensuite `http://127.0.0.1:47821`. Le mode sans TLS est réservé au loopback et aux tests sur le même poste ; il ne doit jamais être exposé au LAN.

## 3. Réseau local (serveur déjà configuré)

Le LAN exige HTTPS. Avant d'autoriser d'autres postes :

1. Émettre un certificat pour le nom DNS local du serveur ou son IP fixe.
2. Installer l'autorité racine sur les postes clients.
3. Configurer le serveur avec `UNIVIA_TLS_CERT_FILE`, `UNIVIA_TLS_KEY_FILE`, un `UNIVIA_SETUP_TOKEN` unique et `UNIVIA_CORS_ORIGINS=https://univiaschool.vercel.app` (origine exacte du setup hébergé).
4. Autoriser le port du service uniquement sur les réseaux privés et réserver l'adresse du serveur.
5. Vérifier le certificat, l'identité de l'école et le pare-feu avant d'appairer les postes.

La découverte réseau n'accorde aucun droit d'administration. L'installation sur un serveur dédié devra exiger un canal d'administration déjà configuré, une authentification administrative, un préflight non destructif, une confirmation et un plan de rollback. SSH et WinRM restent des pistes conditionnelles, pas des prérequis universels.

## 4. Synchronisation et continuité en mode Local

- Le serveur local conserve la source de vérité métier.
- Les événements autorisés sont envoyés périodiquement vers le Cloud UNIVIA.
- La synchronisation doit être idempotente, traçable et reprenable.
- Une panne Cloud ne doit pas supprimer la file locale.
- Une panne du serveur local ne provoque pas de bascule automatique vers le Cloud.
- Les données qui ne doivent pas être publiées doivent être exclues explicitement.

Le connecteur cloud par établissement et son jeton doivent être provisionnés avant toute ouverture aux écoles. Aucun jeton réel ne doit être commité.

## 5. Licence

Le modèle local prévoit une licence annuelle associée à un seul établissement, avec 30 jours de grâce puis lecture seule ; les données restent consultables et exportables. Le SaaS Cloud suit sa politique de suspension propre (DEC-040, 7 jours de grâce). Ne pas appliquer la politique d'un mode à l'autre.

## 6. Construire les installateurs Windows

Prérequis pour construire depuis Windows : Node.js 22+, Rust stable, Visual Studio Build Tools avec la charge « Développement Desktop en C++ », et WebView2.

Sur le poste de build, générer une paire de clés updater Tauri si elle n'existe pas :

```powershell
npx @tauri-apps/cli signer generate -w "$env:USERPROFILE\.tauri\univia.key"
```

Configurer uniquement la clé publique dans `src-tauri\tauri.conf.json`. La clé privée reste hors du dépôt et ne doit jamais être communiquée.

Puis lancer :

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-windows.ps1
```

Le script exécute les tests et le typecheck, puis construit les paquets NSIS et MSI. **Le client Tauri ne construit ni n'embarque le sidecar du serveur local dans cette tranche.**

Sans certificat Authenticode, SmartScreen peut afficher un avertissement lors de l'installation.

## 7. Preuves encore requises

Avant d'annoncer le client Windows comme prêt pour les établissements, il faut démontrer sur un vrai Windows :

- build NSIS et MSI, installation et premier démarrage ;
- chargement du setup officiel et choix Cloud/Local ;
- connexion réelle à un serveur local HTTPS sur le LAN depuis plusieurs postes ;
- futur provisioning « cet ordinateur » et « serveur dédié » ;
- reprise après panne, sauvegarde/restauration et mise à jour signée ;
- premier démarrage utilisable sans Internet si le mode Local est présenté comme entièrement autonome.

Aucune validation Windows réelle n'est déduite d'un test Linux, d'un test statique ou de la seule présence de la configuration Tauri.
