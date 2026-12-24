# UNIVIA Desktop — premier shell Tauri

Ce shell Tauri 2 ouvre le parcours web UNIVIA existant dans une fenêtre
Windows native. L’URL de production est configurée dans
`tauri.conf.json` (`frontendDist`), plutôt que de copier une partie des
routes Next.js dans un faux export statique.

## Périmètre réellement fourni

- fenêtre Tauri 2 et icône UNIVIA ;
- chargement HTTPS de `/setup` sur l’instance UNIVIA existante ;
- MSI WiX en français ;
- build Windows exécuté dans le workflow GitHub Actions dédié ;
- aucune permission Tauri IPC accordée au contenu distant.

Il s’agit d’un shell cloud. Il ne rend pas encore le mode local opérationnel :
le serveur local présent dans `desktop/` ne sert pas les routes métier et
l’interface distante ne dispose pas encore d’un adaptateur local compatible
CORS/CSP. Le parcours « serveur dans l’établissement » ne doit pas être
annoncé comme utilisable depuis cet installeur.

## Développement

Prérequis : Node.js 22, Rust stable et les dépendances système Tauri 2.

```bash
npm ci
npm run dev
npm run tauri:dev
```

Le shell charge le serveur Next.js local en développement et l’URL cloud
configurée lors d’un build de distribution.

## MSI Windows

```powershell
npm ci
npm run tauri:build:windows
```

Le MSI attend WiX sur un runner Windows. Le WebView2 bootstrapper est
téléchargé par l’installeur si le runtime manque ; Windows 10 récent et
Windows 11 incluent normalement le runtime.

Les artefacts CI sont **non signés et réservés à la vérification technique**.
La signature Authenticode et la signature cryptographique de l’auto-update
n’existent pas dans ce lot : elles nécessitent une identité de publication et
des secrets de signature conservés hors du dépôt. Aucun auto-update n’est
activé.
