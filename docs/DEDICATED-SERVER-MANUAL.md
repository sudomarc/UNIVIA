# Paquet serveur dédié Windows — installation guidée

Ce paquet fournit le serveur Node SEA, l’interface Web locale `ui/`, les outils TLS, un exemple de configuration et un script interactif. Il est destiné à un administrateur local autorisé.

## Installation guidée

1. Sur le serveur Windows, créer `C:\ProgramData\Carbone\UNIVIA`.
2. Décompresser tous les fichiers du paquet dans ce dossier, en conservant `ui/`.
3. Créer dans le DNS interne un enregistrement pour le nom choisi (par exemple `univia.etablissement.local`) vers l’adresse du serveur.
4. Ouvrir PowerShell avec le compte qui exécutera le serveur, puis lancer :

```powershell
powershell -ExecutionPolicy Bypass -File .\setup-dedicated-server.ps1
```

Le script demande l’identifiant et le nom de l’école, le nom DNS interne et le jeton de licence. Il valide les formats, génère la CA et le certificat TLS, protège le dossier de données, écrit `install.json`, affiche l’adresse HTTPS, le code d’appairage et l’empreinte SHA-256 de la CA publique.

Le script demande ensuite le premier identifiant et mot de passe Direction et démarre le serveur en premier plan. Le mot de passe est transmis au processus local puis haché par LocalAuth ; il n’est pas écrit dans `install.json`.

## Première confiance TLS sur les postes LAN

Le fichier `.cer` public est distribué hors bande (support administrateur ou canal interne contrôlé). Vérifiez son empreinte SHA-256 avec l’administrateur avant de l’importer sur chaque poste client. N’essayez pas d’établir la première confiance en téléchargeant la CA depuis une connexion HTTPS encore non approuvée.

```powershell
certutil -user -addstore Root .\univia-local-root.cer
```

Le DNS du serveur doit résoudre exactement le nom couvert par le certificat. TCP 47821 doit être autorisé uniquement sur le profil réseau Windows Privé. Depuis un navigateur Edge/Chrome, le site HTTPS UNIVIA peut demander l'autorisation « Réseau local » au premier appairage ; accordez-la, puis réessayez si l'accès avait été refusé.

## Redémarrage et limites

Le serveur tourne au premier plan dans la console PowerShell. Ne fermez pas cette console pendant l’utilisation LAN. Pour redémarrer ultérieurement :

```powershell
.\start-local-server.ps1
```

Le script propose le **démarrage autonome** : bootstrap Direction unique, puis tâche planifiée système `UNIVIA Local Server` au démarrage de Windows (compte SYSTEM, redémarrage automatique, configuration `install.json`), sans session utilisateur. Administrateur local requis. Retrait : `uninstall-univia-service.ps1` (base et sauvegardes conservées). Aucun accès SSH/WinRM n’est créé.

`install.json` contient la licence et la passphrase PFX. Le PFX, sa passphrase, `install.json` et le dossier de données ne doivent jamais être distribués aux postes clients. Seul le certificat `.cer` public peut être distribué.

Le script demande le jeton de synchronisation Cloud par école (facultatif, émis par le Super Admin, voir `docs/CLOUD_SYNC_TOKEN.md`) et récupère la liste signée de révocation officielle (#646). Sans jeton, le serveur local fonctionne ; la sync démarrera après configuration par la Direction.

Ne traitez pas ce paquet comme prouvé en production avant la recette réelle Windows Server (démarrage autonome après reboot, LAN multi-postes, sauvegarde/restauration, synchronisation).
