# UNIVIA Desktop — shell Tauri

L'application Windows ouvre le même assistant de première configuration que le Web :

`https://univiaschool.vercel.app/setup`

Le premier chargement exige Internet. Le site hébergé ne reçoit que deux commandes natives strictement limitées : choix du mode et création du serveur local sur cet ordinateur après validation d'une licence signée. Il ne reçoit ni accès fichiers, ni shell, ni exécution de commande arbitraire.

## Modes actuellement implémentés

- **Cloud** : la base Cloud UNIVIA reste la source de vérité. Le shell ne lance pas SQLite.
- **Local — Cet ordinateur** : le shell peut créer une installation dédiée dans son dossier de données, générer une identité TLS, démarrer le binaire du serveur local après vérification Ed25519 de la licence, créer le premier compte Direction, et redémarrer le serveur lorsque l'application est relancée.
- **Local — Serveur dédié existant** : le setup peut rejoindre un serveur HTTPS déjà installé. L'installateur autonome pour préparer un serveur dédié existant n'est pas encore livré ; la découverte ne lance aucune commande distante.
- **LAN** : un certificat racine public peut être téléchargé et installé manuellement sur les autres postes. Le nom DNS interne doit être résolu par les clients. Le pare-feu est limité au profil privé lorsqu'une règle peut être créée ; sinon une règle manuelle est nécessaire.

## Sécurité et limites réelles

- La page hébergée n'a aucune capacité native générale ; seules les commandes nommées `provision_local_server` et `set_deployment_mode` lui sont accordées.
- Le mot de passe Direction est transmis une seule fois au processus de provisioning, puis haché par LocalAuth. Le jeton de session LocalAuth reste en mémoire du navigateur et n'est pas persisté.
- Le serveur revérifie la licence Ed25519 à chaque démarrage. La liste signée de révocation n'est appliquée que si un jeton valide lui est fourni ; sa distribution officielle reste à livrer dans #646.
- Le setup est hébergé : le client Windows charge la page `/setup` sur Internet à chaque lancement, même après appairage. Seule l’interface du serveur local, servie par le serveur de l’établissement, peut fonctionner sans Internet sur le LAN.
- Le processus local est lancé par l'application Windows ; l'installation comme service Windows indépendant / démarrage système n'est pas encore livrée.
- Le serveur dédié n'est pas automatiquement provisionné et le mode LAN doit être essayé sur Windows réel avant usage en production.
- Le serveur ne reçoit pas encore de jeton d'ingestion Cloud par établissement ; l'outbox reste locale jusqu'à #644. N'ajoutez jamais de clé Supabase `service_role` ou secret dans le binaire.

## Développement Tauri

La page hébergée n’est jamais utilisée comme `devUrl` : elle reçoit uniquement les deux commandes de provisioning limitées via sa règle `remote.urls`. Pour développer localement, lancer Next.js sur `http://localhost:3000/setup`, puis démarrer Tauri dans un second terminal :

```powershell
npm run dev
npx tauri dev
```

L’origine locale de développement reçoit les permissions locales de développement ; elle ne correspond pas à l’origine hébergée de production.

## Build Windows

Prérequis : Node.js 22+, Rust stable, Visual Studio Build Tools (développement Desktop C++) et WebView2.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-windows.ps1
```

Le script construit le serveur Node SEA, le place comme ressource du bundle Tauri, puis construit les paquets NSIS et MSI. La CI Windows doit confirmer le résultat ; aucun build réel n'est revendiqué sans preuve de runner.

## Preuves à obtenir

- Build NSIS et MSI sur runner Windows actif, installation et première ouverture.
- Provisioning sur Windows réel, redémarrage, certificats, pare-feu et accès depuis un second poste.
- Installation serveur dédié indépendante de l'application cliente.
- Démarrage du service sans session interactive, sauvegarde/restauration et mise à jour signée.
- Synchronisation Cloud par jeton école, idempotence, reprise, rotation/révocation.
- Setup hors ligne pour le mode Local.
