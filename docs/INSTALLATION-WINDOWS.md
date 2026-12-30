# UNIVIA Windows — installation et premier démarrage

> **État du code au 30 décembre 2026 :** le shell Tauri ouvre le même assistant `/setup` que le Web. Le client contient le provisioning du profil Local/Cet ordinateur et le serveur Node SEA. Le build et l'installation doivent encore être prouvés sur un vrai Windows ; le premier chargement du setup hébergé exige Internet.

## 1. Parcours initial

1. Installer UNIVIA depuis le paquet NSIS/MSI lorsqu'il est disponible.
2. Ouvrir UNIVIA : le client affiche `https://univiaschool.vercel.app/setup`.
3. Activer la licence Ed25519 ; elle est revérifiée côté serveur. La liste de révocation publiée après émission n'est pas encore distribuée automatiquement (#646).
4. Choisir **Cloud** ou **Local**.
5. En Cloud, l'assistant vérifie le service ; aucune base SQLite locale n'est lancée.
6. En Local, choisir **Cet ordinateur** ou **Serveur dédié existant**.

Le choix de source de vérité est explicite. Une ancienne base `%APPDATA%\\com.carbone.univia\\univia.sqlite` suffit à bloquer le passage silencieux vers Cloud ou vers un serveur dédié, même si le nouveau fichier de configuration locale n’existe pas encore. Une panne réseau ne déclenche jamais de bascule automatique entre local et cloud.

## 2. Local — Cet ordinateur

### Mise à niveau d’une ancienne version Tauri

Avant d’exécuter l’installateur mis à jour, fermez complètement l’ancienne application UNIVIA et vérifiez que son ancien processus serveur n’écoute plus sur TCP 47821. Si le port reste occupé, ne forcez pas l’arrêt d’un processus inconnu : fermez l’ancienne application, puis redémarrez Windows si nécessaire.

La base existante reste à son emplacement historique `%APPDATA%\com.carbone.univia\univia.sqlite`. Le nouveau serveur ouvre cette même base et conserve son `installation_id` et sa file d’attente. Il vérifie le `school_id` intégré à SQLite contre la nouvelle licence ; une autre école est refusée sans modifier la base. Ne supprimez pas ce dossier pendant la mise à niveau. Faites une sauvegarde vérifiée avant de remplacer l’installateur.

L’ancienne configuration TLS et ses variables d’environnement ne sont pas réutilisées automatiquement. Le nouvel assistant demande une licence valide, génère une nouvelle identité TLS et réinitialise le code d’appairage ; il faudra distribuer le nouveau certificat racine aux postes LAN.
Ce profil est disponible depuis le client Windows (pas depuis un navigateur ordinaire). En mise à niveau d’une ancienne installation Tauri, le serveur réutilise le fichier historique `%APPDATA%\\com.carbone.univia\\univia.sqlite` : il ne déplace ni ne remplace la base. Le contrôle `school_id` intégré à SQLite bloque l’ouverture si la licence ne correspond pas à l’école existante. Ne supprimez pas le dossier AppData pendant la mise à niveau.

1. Saisir un nom DNS interne complet, par exemple `univia.etablissement.local`. Il doit être résolu par les autres postes du LAN.
2. Définir l'identifiant et un mot de passe fort pour le premier compte Direction.
3. L'assistant demande au shell Tauri d'initialiser son dossier local, de générer une racine CA et un certificat serveur pour ce nom DNS, puis de démarrer le binaire local.
4. La licence signée est revérifiée avant l'ouverture du serveur ; une liste de révocation vérifiée n'est appliquée que lorsqu'elle est fournie. Le mot de passe Direction est haché par LocalAuth.
5. Une fois le serveur vérifié, l'assistant authentifie le compte Direction auprès du LocalAuth du serveur.

Le dossier local est séparé des fichiers de l'application. Le serveur utilise HTTPS. Une règle entrante TCP 47821 est tentée sur le profil **Privé** uniquement ; si Windows refuse sa création automatique, un administrateur doit créer cette règle manuellement. N'autorisez pas le port sur le profil Public.

### Autres postes de l'établissement

1. Depuis le setup, télécharger le certificat racine public à l'adresse `/.well-known/univia/ca.cer`.
2. Installer ce certificat dans « Autorités de certification racines de confiance » sur chaque poste client, après vérification de son empreinte avec l'administrateur.
3. Vérifier que le nom DNS choisi résout bien vers le poste serveur.
4. Ouvrir le setup UNIVIA sur chaque poste et choisir Local → Serveur dédié existant ; saisir l'adresse HTTPS et le code d'appairage.

Ne partagez jamais le fichier PFX, sa passphrase, le fichier de configuration local ou le dossier de données. Le certificat `.cer` est le seul élément à distribuer aux postes clients.

**Limite :** le serveur local est lancé par le client Windows et redémarre lorsque ce client est relancé. Il n'est pas encore installé comme service Windows indépendant qui démarre automatiquement sans session utilisateur. Garder l'application ouverte sur le poste hôte pendant les heures de travail.

## 3. Local — Serveur dédié existant

Le parcours actuel peut vérifier et rejoindre un serveur HTTPS déjà installé et autorisé par l'administrateur informatique.

L'installateur autonome qui crée un service Windows dédié, sa tâche de démarrage, son ACL et son pare-feu n'est pas livré dans ce lot. Ne saisissez pas des identifiants administrateur distants dans le client ; aucune connexion SSH/WinRM automatique n'est effectuée. L'installation serveur doit être exécutée localement par l'administrateur autorisé selon une procédure distincte avant l'appairage des clients.

## 4. Cloud

- La base Cloud UNIVIA est la source de vérité.
- Le client ne démarre aucun serveur SQLite local.
- Internet est requis pour utiliser l'application et charger le setup initial.

## 5. Synchronisation et continuité du mode Local

- SQLite locale reste la source de vérité.
- L'outbox durable conserve les événements en cas de coupure réseau, avec idempotence, backoff et dead-letter.
- Le cloud ne renvoie aucune écriture métier dans la base locale.
- **La synchronisation cloud réelle n'est pas encore activée** : le jeton d'ingestion par établissement n'est pas provisionné. Suivi dans [#644](https://github.com/sudomarc/UNIVIA/issues/644). N'embarquez jamais une clé Supabase `service_role` ou secret dans le client.

## 6. Licence

Le mode Local prévoit 30 jours de grâce puis lecture seule, sans suppression ni verrouillage des données. Le SaaS Cloud applique sa politique séparée DEC-040 : 7 jours de grâce puis suspension. La liste signée de révocation est vérifiée par le serveur local à chaque démarrage.

## 7. Build et preuve

Prérequis : Node.js 22+, Rust stable, Visual Studio Build Tools avec la charge « Développement Desktop en C++ », et WebView2.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-windows.ps1
```

Le script exécute tests/typecheck, construit le serveur Node SEA, puis construit les paquets NSIS et MSI.

## 8. Preuves restantes

Avant toute annonce « prêt pour les établissements », fournir :

- CI GitHub avec runners actifs : tests, typecheck, lint, build web, cargo check et build Windows MSI/NSIS.
- Installation Windows réelle ; démarrage, fermeture, redémarrage et reprise.
- Test sur au moins deux postes du même LAN avec DNS, CA, pare-feu et certificat valides.
- Service dédié indépendant de l'application cliente.
- Test sauvegarde/restauration et mise à jour signée.
- Provisioning d'un jeton d'ingestion par établissement, rotation/révocation et sync Cloud réelle (#644).
- Premier setup Local hors ligne, sans charger le site hébergé.

Aucun test Linux, test statique ou fichier de workflow ne vaut preuve d'installation Windows.
