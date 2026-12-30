# UNIVIA Desktop — shell Tauri

L'application Windows ouvre le même assistant de première configuration que le Web :

`https://univiaschool.vercel.app/setup`

Le parcours existant gère l'activation de licence, le choix **Cloud / serveur local**, les contrôles de disponibilité, l'authentification de l'administrateur et la prise en main. Le shell Tauri ne démarre pas de serveur SQLite au lancement : le mode est choisi dans l'assistant, pas déduit de la machine.

## Comportement actuel des modes

- **Cloud** : l'application utilise l'espace UNIVIA Cloud ; aucune base SQLite locale n'est démarrée par le shell.
- **Serveur local** : l'assistant demande l'adresse HTTPS d'un serveur d'établissement déjà installé et vérifie son identité, son tenant et son protocole.
- **Limite importante** : cette tranche ne provisionne pas encore « cet ordinateur comme serveur » et n'installe pas UNIVIA à distance sur un serveur dédié. Ces deux profils locaux restent à livrer avant de pouvoir annoncer le déploiement local autonome.
- **Première ouverture** : le setup est actuellement chargé depuis le site UNIVIA hébergé ; une connexion Internet est nécessaire pour charger l'assistant. Le fonctionnement local hors ligne commence après l'association à un serveur local opérationnel, mais le premier setup n'est pas encore embarqué hors ligne.

## Sécurité

- Le site distant ne reçoit aucune capacité Tauri IPC ; pas d'exécution de commande, accès fichiers ou accès direct aux API natives.
- Le shell n'exécute aucun serveur local automatiquement.
- Le serveur local autonome reste dans `desktop/` et se lance séparément via `npm run desktop:local-server` après configuration explicite.

## Build Windows

Prérequis : Node.js 22+, Rust stable, Visual Studio Build Tools (développement Desktop C++) et WebView2.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-windows.ps1
```

Le script lance les tests et le typecheck puis construit les installeurs NSIS et MSI. Il ne construit ni ne lance de sidecar local dans le client de bureau.

## Limites non prouvées

Aucun build/installation Windows réel n'est revendiqué par cette documentation. Il reste à démontrer le build MSI/NSIS, l'installation, la connexion à un serveur LAN, la première ouverture hors ligne, l'auto-update signé et la signature Authenticode.
