# Architecture local-first Windows (décision #595 / #208)

Statut : décision produit actée le 2026-12-23. Ce document décrit l'architecture cible et sépare le code présent des preuves encore manquantes.

**État du code dans la branche `feat/desktop-setup-parity` au 2026-12-30** :
- le shell Tauri ouvre le setup hébergé partagé Web/Windows ;
- LocalAuth possède son propre login et son bearer de session éphémère, séparés des sessions Supabase ;
- le mode Local dispose des profils « Cet ordinateur » et « Serveur dédié existant » ;
- le profil « Cet ordinateur » dispose d'un chemin de provisioning Windows natif, d'un binaire Node SEA, d'une licence Ed25519 vérifiée au démarrage, d'une liste de révocation signée, d'un certificat TLS pour un nom DNS interne, d'un compte Direction initial et d'un redémarrage du serveur lorsque le client Tauri est relancé ;
- le profil « Serveur dédié existant » sait rejoindre une installation HTTPS déjà provisionnée ; le paquet dédié peut installer le démarrage autonome Windows (tâche système au boot, `scripts/install-univia-service.ps1`) ;
- le shell Windows bascule vers un parcours hors ligne bundlé équivalent au setup Web si le setup hébergé est injoignable (Cloud jamais simulé hors ligne) ;
- la migration entre sources de vérité est explicite : paquet exporté vérifié (sauvegarde + manifeste SHA-256), enregistrement natif, aucune bascule automatique ;
- le serveur local garde une outbox SQLite durable et le connecteur cloud lecture seule ;
- **aucune preuve d'exécution/compilation Windows n'est disponible dans cette branche** et aucune validation de production n'en découle.

## 1. Décision

UNIVIA propose un produit unique avec trois profils de déploiement :

1. **Ordinateur de l'établissement** : le client Windows peut initialiser un serveur local sur le PC courant.
2. **Serveur dédié existant** : les clients rejoignent un serveur HTTPS préparé par l'administrateur informatique.
3. **Cloud Carbone** : la base Cloud UNIVIA est la source de vérité.

Pour les deux profils locaux, la base SQLite locale est la source de vérité métier. L'absence d'Internet ne bloque pas les opérations métier locales. La synchronisation prévue est unidirectionnelle local → cloud ; le cloud ne réécrit jamais dans la base locale. Aucune bascule automatique ou résolution de conflit multi-master n'est admise.

## 2. Serveur local

- SQLite WAL, schéma versionné, outbox transactionnelle et événements idempotents.
- Authentification LocalAuth par rôle, mots de passe dérivés avec scrypt, sessions hachées.
- Sauvegarde locale vérifiée, journal, reprise après coupure et planification quotidienne dans le processus serveur.
- HTTPS obligatoire hors loopback. Le client Windows peut générer une CA locale, un certificat serveur lié à un nom DNS choisi et un PFX ; la CA publique est téléchargeable pour les postes du LAN.
- La règle pare-feu automatique, lorsqu'elle est autorisée, est limitée au profil Windows Private.
- Le client lance le processus serveur et le relance lors de son prochain démarrage. Le démarrage autonome sans session utilisateur s'installe explicitement (bouton setup ou script administrateur) : tâche planifiée système `UNIVIA Local Server` au boot, redémarrage automatique, configuration lue depuis `install.json` (`UNIVIA_LOCAL_CONFIG_FILE`).
- Le client ne donne aucun accès de shell ou d'accès fichiers à la page distante ; les deux commandes natives de setup sont explicitement limitées.

## 3. Licence

- Licence annuelle signée Ed25519 liée à un établissement.
- La vérification côté serveur se fait sur le jeton de licence et l'identifiant de l'établissement. Le champ `revokedAt` est contrôlé et la liste signée de révocation est distribuée par `GET /api/license/revocation` (séquence anti-rollback, expiration ≤ 45 jours, cache local vérifié, recheck périodique, lecture seule si liste périmée hors ligne) : voir `docs/REVOCATION_LIST.md` (#646). La publication effective de la première liste (variable serveur Vercel) et le déploiement restent des actions manuelles de Patrick.
- 30 jours de grâce en mode Local, puis lecture seule ; aucune suppression ou confiscation des données.
- La licence ne remplace jamais les permissions par rôle.

## 4. Synchronisation et projection Cloud

Le jeton d'ingestion par école est livré dans le code (#644) : émission Super Admin avec affichage unique, hash salé côté cloud, endpoint d'ingestion lié au tenant, rotation/révocation, coffre local 0600 et migration `20270105000000_school_sync_tokens.sql` prouvée sur PostgreSQL éphémère deux écoles. **La sync n'est pas encore opérationnelle en Production** : migration non appliquée (jeton Supabase expiré, sauvegarde/autorisation dédiées requises) et app non déployée. Voir `docs/CLOUD_SYNC_TOKEN.md`.

Aucune clé Supabase `service_role` ou API secret ne doit être embarquée dans le client, le serveur local, le dépôt ou une variable publique. Il faut une authentification de service propre à l'établissement, avec stockage de hash, rotation, révocation, isolation tenant et vérification côté serveur. Le cloud reçoit seulement la projection autorisée et n'envoie jamais de mutations vers SQLite.

## 5. Trois profils et état actuel

| Profil | Fonction disponible dans la branche | Éléments non livrés / non prouvés |
| --- | --- | --- |
| Cloud | Setup Cloud ; aucun serveur SQLite ne démarre sur une installation fraîche | Build Windows, connexion Cloud de bout en bout et installation réelle |
| Local — Cet ordinateur | Provisioning natif Windows codé ; licence, TLS, premier compte, sidecar, démarrage autonome explicite, shell hors ligne | Build/installation Windows réel, test LAN, sauvegarde/restauration en conditions réelles |
| Local — Serveur dédié | Le client peut vérifier et rejoindre un serveur HTTPS déjà installé ; paquet avec service autonome optionnel | Recette Windows Server réelle, administration isolée |
| Local → Cloud | Outbox, worker, sink, jeton par école hashé, endpoint d'ingestion tenant, rotation/révocation (#644) | Application Production de la migration, déploiement, première émission et sync réelle |

## 6. Vérifications attendues avant annonce de disponibilité

- CI complète : tests, typecheck, lint, build web, validation Cargo/Tauri et build NSIS+MSI sur runner Windows.
- Installation sur Windows réel, ouverture, fermeture et redémarrage.
- Serveur local accessible depuis au moins deux postes du LAN avec DNS, CA et pare-feu vérifiés.
- Authentification Direction LocalAuth, rôles et isolation de l'établissement vérifiés.
- Panne réseau, sauvegarde/restauration et reprise après interruption reproduites.
- Installation autonome serveur dédié validée.
- Jeton de synchronisation par école, rotation/révocation et ingestion cloud validées sans clé Supabase dans le binaire.
- Premier démarrage Local sans Internet si ce niveau d'autonomie est annoncé.

Une configuration Tauri, un workflow ou un test statique ne constitue pas une preuve de build ni d'installation Windows.
