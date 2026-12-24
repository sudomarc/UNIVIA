# UNIVIA Desktop — shell Tauri local-first

Fenêtre Windows native qui démarre le **sidecar serveur local**
(`univia-local-server`, Node SEA, voir `scripts/build-windows.ps1`) et
affiche l'**interface bundlée** (`desktop/ui`), sans aucun contenu distant.
Les autres postes de l'école utilisent leur navigateur sur le réseau local.

## Périmètre fourni (code + tests, pas encore prouvé sur Windows réel)

- frontend local bundlé (`frontendDist: ../desktop/ui`), CSP restrictive ;
- sidecar déclaré (`bundle.externalBin`), données dans
  `%APPDATA%\com.carbone.univia\` (conservées à la désinstallation) ;
- installeurs **NSIS + MSI** en français, WebView2 embarqué (pas de
  téléchargement requis à l'installation) ;
- updater Tauri préparé : endpoint + `createUpdaterArtifacts`, clé publique
  **placeholder** à remplacer par Patrick, clé privée jamais dans le dépôt ;
- capacités limitées : interface locale, exécution du seul sidecar, updater.

## Développement / build

Prérequis : Node.js 22+, Rust stable, dépendances système Tauri 2.
Guide complet : `docs/INSTALLATION-WINDOWS.md`.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-windows.ps1
```

## Limites assumées

Aucun build/installation Windows réel à ce jour (CI GitHub bloquée par la
facturation, jamais déclarée verte sans exécution) ; pas de signature
Authenticode (SmartScreen avertira) ; sans certificat TLS configuré, le
sidecar n'écoute que 127.0.0.1 — le LAN exige le plan certificat du guide.
