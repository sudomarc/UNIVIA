# Paquet serveur dédié Windows — procédure manuelle

Ce paquet contient le binaire serveur Node SEA, l’interface Web locale `ui/`, le générateur TLS, un lanceur en premier plan et un exemple de configuration. Il ne contient aucune clé privée, licence ou jeton réel.

## Limites

Cette procédure est une voie manuelle pour un administrateur local autorisé. Elle **n'installe pas un service Windows ni une tâche de démarrage automatique**. La console PowerShell doit rester ouverte pendant que les postes LAN utilisent le serveur. Ce paquet n'est pas encore une solution de production autonome.

## Préparation

1. Sur le serveur dédié Windows, créer le répertoire réservé `C:\ProgramData\Carbone\UNIVIA`.
2. Décompresser les fichiers du paquet dans ce répertoire.
3. Ouvrir PowerShell avec le compte administrateur autorisé.
4. Choisir un nom DNS interne (par exemple `univia.etablissement.local`) et créer son enregistrement vers l'adresse du serveur dans le DNS de l'établissement.
5. Générer l'identité TLS pour ce nom DNS :

```powershell
$tlsJson = .\provision-local-tls.ps1 -DataDirectory "C:\ProgramData\Carbone\UNIVIA" -HostName "univia.etablissement.local"
$tls = $tlsJson | ConvertFrom-Json
```

Le script écrit le certificat racine public `tls\univia-local-root.cer`, le PFX privé et les métadonnées de provisioning. Le PFX et sa passphrase ne doivent jamais être copiés vers les postes clients. Distribuez le fichier `.cer` aux autres postes par un canal administrateur hors bande (clé USB ou partage interne contrôlé) et vérifiez son empreinte avec l’administrateur avant de l’installer.

## Configuration

Copier `local-install.example.json` en `install.json` et renseigner les valeurs suivantes avec les données émises par la licence et le script TLS :

- `schoolId` et `schoolName` : identité exacte de l'établissement lié à la licence.
- `licenseToken` : jeton Ed25519 signé.
- `revocationListToken` : liste signée courante, si elle est disponible.
- `setupToken` et `installationId` : valeurs de `$tls`. Le code d’appairage est un GUID sans séparateurs (32 caractères hexadécimaux).
- `host` : le nom DNS choisi.
- `pfxFile`, `pfxPassphrase`, `caFile` : valeurs correspondantes de `$tls`.
- `cloudSyncUrl` et `cloudSchoolToken` : laisser vides tant que le mécanisme de jeton par école (#644) n'est pas livré.

Le générateur TLS applique une ACL au dossier de données. Conservez `install.json` sur le serveur, ne le partagez pas et protégez ses sauvegardes ; il contient des secrets de licence et de TLS.

## Démarrage manuel

Au premier démarrage uniquement, créer le compte Direction initial :

```powershell
.\start-local-server.ps1 -BootstrapDirection
```

Le script demande un identifiant et un mot de passe, lance le serveur au premier plan et écrit le journal dans `data\server-runtime.log`. LocalAuth ne crée le compte Direction que si aucun utilisateur local n'existe déjà. Pour les redémarrages suivants :

```powershell
.\start-local-server.ps1
```

Ne fermez pas la console pendant l'utilisation LAN. Le serveur ne démarrera pas automatiquement après un reboot dans cette version.

## Réseau de l'établissement

- Le serveur écoute en HTTPS sur TCP 47821.
- Le générateur tente de créer une règle entrante limitée au profil réseau **Privé**. Vérifiez le résultat ; si la règle n'a pas été créée, configurez-la via l'interface Windows Defender Firewall en limitant strictement au profil Privé.
- Sur chaque poste client, importez le fichier `.cer` distribué hors bande, après vérification de son empreinte : `certutil -user -addstore Root .\univia-local-root.cer`. N’ignorez pas l’avertissement TLS et ne téléchargez pas ce certificat depuis une connexion HTTPS qui n’est pas encore approuvée.
- Une fois la racine approuvée, l’endpoint `https://univia.etablissement.local:47821/.well-known/univia/ca.cer` peut servir à vérifier ou récupérer la copie publique ; il ne remplace pas la distribution initiale hors bande.
- Les clients doivent résoudre exactement le nom DNS couvert par le certificat.

## Non livré

- Service Windows indépendant, tâche de démarrage et reprise automatique sans session interactive.
- Installation distante SSH/WinRM.
- Provisioning automatique du jeton d'ingestion Cloud par établissement (#644).
- Test réel sur Windows Server et réseau multi-postes.

Ne traitez pas ce paquet comme un installateur de production tant que ces limites ne sont pas résolues.
