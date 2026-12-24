# UNIVIA Windows — installation, pas à pas (français simple)

> **État honnête au 2026-12-24** : le serveur local, les rôles, la
> sauvegarde/restauration, le journal, la sync quotidienne et la configuration
> des installeurs (NSIS + MSI) sont dans le dépôt et testés automatiquement.
> **L'installeur n'a pas encore été fabriqué ni installé sur un vrai Windows**
> (pas de compilateur Windows dans l'environnement de développement, CI
> GitHub bloquée par la facturation). Les étapes B ci-dessous sont à faire
> une fois sur le Windows de Patrick. L'issue #600 reste ouverte jusque-là.

Deux chemins : **A. Tester tout de suite** (sans installeur) —
**B. Fabriquer l'installeur Windows**.

---

## A. Tester tout de suite

1. Installe **Node.js LTS 22 ou plus** : https://nodejs.org → bouton LTS → tout par défaut.
2. Ouvre un terminal dans le dossier du dépôt UNIVIA.
3. Lance le serveur local en mode test (ce poste seulement, pas le réseau) :

   ```powershell
   $env:UNIVIA_LOCAL_DATA_DIR = "$env:USERPROFILE\univia-data"
   $env:UNIVIA_SCHOOL_ID = "ecole-test"
   $env:UNIVIA_SCHOOL_NAME = "École Test"
   $env:UNIVIA_ALLOW_INSECURE_LOOPBACK = "1"
   $env:UNIVIA_ADMIN_USERNAME = "direction"
   $env:UNIVIA_ADMIN_PASSWORD = "un-mot-de-passe-long"
   npm run desktop:local-server
   ```

4. Ouvre le navigateur sur **http://127.0.0.1:47821** et connecte-toi avec le
   compte direction créé à l'étape 3. Il n'y a **aucun PIN ni compte par
   défaut** : crée ensuite un compte par rôle (Scolarité, Comptabilité,
   Enseignant, Agent, Admissions) depuis l'API ou avec l'aide de Marco.
5. Parcours à tester (chaque action arrive dans la file d'un autre rôle) :
   Admissions enregistre une candidature → Direction décide → Scolarité
   valide → Comptabilité encaisse → Direction voit l'encaissement ;
   Enseignant saisit une note → Scolarité publie ; Agent pointe un matricule.
6. Direction : **Sauvegarder maintenant**, puis **Synchroniser** (le cloud
   doit être configuré, voir plus bas ; sinon un message clair l'indique et
   rien n'est perdu).

La base de l'école vit dans le dossier de données (`univia.sqlite`), les
sauvegardes quotidiennes dans `sauvegardes\` (30 gardées), le journal dans
`journal.log`. Pour repartir de zéro en test : arrête le serveur (Ctrl+C),
supprime le dossier de données, relance.

## Le réseau de l'école (plusieurs postes)

Le mode LAN exige **HTTPS** : sans certificat, le serveur refuse d'écouter
sur le réseau (il ne sert que le poste lui-même). Plan certificat :

1. Crée une autorité interne (par exemple avec `mkcert`) sur le poste serveur,
   émet un certificat pour le nom du serveur (ex. `univia.ecole.local`) ou son
   adresse IP fixe.
2. Installe l'autorité racine sur chaque poste de l'école (une fois).
3. Lance le serveur avec `UNIVIA_TLS_CERT_FILE` et `UNIVIA_TLS_KEY_FILE`,
   plus `UNIVIA_SETUP_TOKEN` : un code secret affiché à l'installateur, demandé
   par l'assistant de configuration. Sans ce code, le serveur ne révèle ni
   l'école ni l'installation sur le réseau.
4. Pare-feu Windows : autorise l'application sur les **réseaux privés**
   uniquement. Réserve l'adresse IP du poste serveur dans le routeur
   (bail DHCP statique) pour qu'elle ne change pas.
5. Autres postes : navigateur sur `https://univia.ecole.local:47821`,
   rien à installer. Rotation : réémettre le certificat avant expiration
   (1 an) et redémarrer le service ; la clé privée reste sur le poste serveur.

## Synchronisation quotidienne et cloud lecture seule

- Le directeur connecte Internet une fois par jour ; le service synchronise
  automatiquement à 18 h (réglable : `UNIVIA_SYNC_HOUR`) et sauvegarde.
- Configuration cloud : `UNIVIA_CLOUD_SYNC_URL` (HTTPS) et
  `UNIVIA_CLOUD_SCHOOL_TOKEN` (jeton propre à l'école, fourni par UNIVIA,
  jamais dans le dépôt). Le cloud reçoit une **projection lecture seule**
  pour les familles ; il ne réécrit jamais dans l'école.
- Hors ligne ou cloud en panne : les actions restent en file, réessayées
  avec des délais croissants ; après 8 échecs un événement passe en
  « bloqué » visible dans l'état Direction, jamais supprimé en silence.

## Licence

Licence annuelle liée à une seule école, postes illimités, prix provisoire
2 000 000 GNF/an. Expiration : 30 jours de grâce (écriture possible), puis
lecture seule — **les données restent toujours consultables et exportables**.
La révocation passe par une liste signée (`NEXT_PUBLIC_UNIVIA_REVOCATION_LIST`)
distribuable hors ligne. `UNIVIA_LICENSE_STATE` (`active`, `grace`,
`read_only`, `revoked`) reflète l'état vérifié à l'activation.

## B. Fabriquer l'installeur Windows (.exe NSIS + .msi)

Une seule fois, sur ton Windows :

1. **Node.js LTS**, **Rust** (https://rustup.rs), **Visual Studio Build
   Tools** (charge « Développement Desktop en C++ »).
2. Clés auto-update (une seule fois) :
   `npx @tauri-apps/cli signer generate -w "$env:USERPROFILE\.tauri\univia.key"`
   puis colle la clé **publique** affichée dans `src-tauri\tauri.conf.json`
   (`plugins.updater.pubkey`), à la place du texte `REMPLACER_...`.
   La clé **privée** ne quitte jamais ton poste, jamais dans GitHub.
3. Lance :

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\build-windows.ps1
   ```

   Le script lance les tests, fabrique le serveur en exécutable unique
   (sidecar), puis les installeurs dans
   `src-tauri\target\release\bundle\nsis\` et `...\msi\`.
4. Sans certificat de signature de code (Authenticode, décision/coût à
   prendre), SmartScreen affichera « Windows a protégé votre ordinateur » :
   « Informations complémentaires » → « Exécuter quand même ».

## Installer à l'école, désinstaller, restaurer

1. Poste serveur (direction ou secrétariat, branché, allumé aux heures de
   travail) : lance l'installeur, tout par défaut, autorise le pare-feu
   (réseaux privés).
2. Premier lancement : active la licence de l'école, crée le compte
   direction, puis un compte par rôle. Change tout mot de passe temporaire.
3. **Désinstallation** : l'application se désinstalle normalement ; les
   données de l'école (`%APPDATA%\com.carbone.univia\`) sont **conservées**
   pour ne jamais perdre la base par accident. Supprime ce dossier à la main
   seulement si l'école veut vraiment tout effacer, après sauvegarde externe.
4. **Restauration** : arrête l'application, copie la sauvegarde choisie
   (`sauvegardes\univia-sauvegarde-*.sqlite`) par-dessus `univia.sqlite`
   dans le dossier de données (garde une copie de l'ancienne base), relance.
   Une sauvegarde d'une autre école est refusée par l'outil de restauration.
5. Copie régulièrement `sauvegardes\` sur une clé USB ou un disque externe.

## Ce qui reste à prouver sur Windows réel

Build NSIS+MSI, installation, premier démarrage, deuxième poste LAN +
pare-feu + certificat, désinstallation (données conservées), restauration,
mise à jour signée (clés à générer chez Patrick), certificat Authenticode
(décision). Tant que ce n'est pas fait, ne pas annoncer l'installeur comme
prêt pour les écoles.
