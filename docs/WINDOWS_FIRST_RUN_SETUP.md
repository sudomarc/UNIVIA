# UNIVIA Setup — premier démarrage Windows

**Issue :** #600  
**Statut :** spécification d'implémentation, pas une preuve de fonctionnalité livrée.  
**État au 2026-12-24 (Bloc D) :** parcours `/setup` durci (licence Ed25519, révocation par liste signée, admin lié à l'école, état persisté validé), serveur local complet dans `desktop/` (6 rôles métier, auth locale, sauvegarde/restauration, journal, sync quotidienne planifiée, connecteur cloud lecture seule), Tauri bundlé local + sidecar préparé, NSIS+MSI configurés, guide `docs/INSTALLATION-WINDOWS.md`. Restent non prouvés : build/installateur Windows réel et signé, installation sur machine Windows, essai LAN multi-postes, auto-update signé. L'issue #600 reste donc ouverte.
**Architecture parente :** #595 — Tauri 2, interface React, serveur Node.js + SQLite WAL en mode local.

## 1. Objectif produit

Au premier lancement, une personne de l'établissement doit pouvoir activer UNIVIA, choisir son mode d'exploitation, vérifier son environnement, créer/activer son accès administrateur et découvrir les principales actions. Le parcours doit être compréhensible sans connaissance réseau ou base de données.

Le premier démarrage est un assistant guidé, pas un écran de configuration technique. Il doit être réouvrable depuis les paramètres sans réinitialiser les données.

## 2. Deux modes explicites, deux sources de vérité

### Mode établissement — serveur local

- Le serveur Node.js de l'école héberge la base SQLite WAL et constitue l'unique source de vérité pour les opérations scolaires.
- Les postes du même établissement se connectent au serveur via le LAN, au moyen d'un navigateur ; ils n'installent pas chacun une base.
- Le serveur local peut fonctionner sans Internet pour les opérations prises en charge.
- La synchronisation est un flux sortant local → cloud, transactionnel, reprenable et idempotent. Le cloud est une projection de consultation et un registre de licence ; il ne renvoie jamais de modifications métier dans la base locale.
- La fréquence cible décidée est au moins quotidienne. Une synchronisation manquée doit être visible, sans supprimer ni invalider les opérations locales.

### Mode UNIVIA Cloud — sans serveur d'établissement

- Aucun serveur local n'est requis.
- L'application utilise directement le service cloud UNIVIA existant ; le cloud est la source de vérité.
- Une panne Internet rend les opérations cloud indisponibles. L'interface doit l'indiquer clairement et ne doit pas prétendre avoir sauvegardé une saisie hors ligne.
- Le mode cloud ne devient pas automatiquement un mode local. Une éventuelle capacité offline future est une fonctionnalité distincte, avec stockage durable, file d'écriture, idempotence et résolution de conflits testés.

### Règle de non-bascule

La sélection est explicite, persistée et liée à l'identité de l'établissement. Si le serveur local devient inaccessible, UNIVIA reste en mode local et affiche un diagnostic / une procédure de reprise. Il est interdit de basculer silencieusement vers le cloud : cela créerait deux sources de vérité et pourrait produire des écritures divergentes.

Un changement de mode est une migration administrative distincte : sauvegarde vérifiée, état de synchronisation rapproché, prérequis validés, confirmation explicite et procédure de retour. Ce n'est jamais une stratégie de retry réseau.

## 3. Parcours UX

### Écran 0 — ouverture de marque

- Fond sobre, logo UNIVIA animé brièvement, apparition du nom UNIVIA
- Animation courte, non bloquante ; respecter `prefers-reduced-motion`.
- Si la configuration existe déjà, afficher un bref état de vérification puis ouvrir le mode configuré, sans rejouer l'assistant complet.

### Écran 1 — bienvenue et licence

Titre : **Bienvenue sur UNIVIA**  
Texte : « Activez la licence de votre établissement pour configurer votre espace de travail. »

- Champ de clé avec normalisation visuelle (espaces et tirets), bouton afficher/masquer si nécessaire, collage autorisé.
- Ne jamais écrire la clé en clair dans les logs, analytics, URL, crash reports ou stockage non protégé.
- États distincts : vérification, clé invalide, licence révoquée, licence expirée, licence associée à une autre école, réseau indisponible, service de licence indisponible.
- L'erreur doit expliquer l'action suivante sans révéler si une clé appartenant à un autre client existe.

### Écran 2 — choix de fonctionnement

Deux cartes de même importance :

**Nous avons un serveur dans l'établissement**  
« Les équipes travaillent sur le réseau local. Les données restent sur le serveur de l'école et se synchronisent avec UNIVIA Cloud lorsque Internet est disponible. »

**Nous utilisons UNIVIA Cloud**  
« Aucun serveur à installer. Connectez-vous directement à UNIVIA via Internet. »

Ne pas pré-sélectionner un mode en se basant uniquement sur une détection réseau incertaine. Expliquer le choix avant confirmation.

### Écran 3A — configuration locale

- Saisir ou découvrir l'adresse du serveur LAN ; la découverte automatique n'est qu'une aide, jamais une preuve d'identité.
- Valider TLS / identité de l'installation, identifiant établissement, version du protocole, santé API et compatibilité de version.
- Afficher le nom de l'établissement retourné par le serveur et demander confirmation.
- Si le serveur est absent : conserver le mode choisi, proposer réessai, aide réseau et retour à l'écran précédent. Ne pas rediriger vers le cloud.
- Si ce poste est le serveur : installation et démarrage du service local doivent être des étapes explicites et vérifiables. Ne jamais supposer que le service est déjà installé.

### Écran 3B — configuration cloud

- Vérifier la connectivité au service cloud UNIVIA et la disponibilité du service de licence.
- Lier l'installation à l'identité de l'établissement issue de la licence ; ne pas accepter un identifiant d'établissement libre fourni par le client.
- Utiliser le flux d'authentification existant (invitation / activation sûre). Ne jamais créer un mot de passe par défaut ou afficher un secret.
- Si Internet est indisponible, proposer de réessayer ou quitter ; ne pas continuer vers un faux état « prêt ».

### Écran 4 — compte administrateur

- Activer le compte directeur / administrateur via une invitation ou un flux Auth existant.
- Le compte doit être rattaché au tenant validé et recevoir uniquement les permissions prévues.
- Le provisioning doit être idempotent : reprendre une étape ne doit pas créer de deuxième établissement, abonnement ou compte.
- Ne jamais utiliser de clé service_role dans le client Windows ou dans une variable exposée au navigateur.

### Écran 5 — vérification finale

Afficher une checklist réelle, avec résultat vérifié ou statut non vérifié :
- licence et établissement ;
- mode d'exploitation ;
- serveur local / cloud joignable ;
- base de données disponible ;
- version du protocole compatible ;
- synchronisation initiale (mode local seulement) ;
- compte administrateur activé ;
- sauvegarde et mise à jour (uniquement si leur disponibilité a réellement été vérifiée).

Ne jamais afficher une coche verte si un contrôle n'a pas été exécuté.

### Écran 6 — scanner mobile

Étape facultative mais recommandée pour le suivi des présences par QR.

- Afficher le QR code et le lien direct vers le scanner PWA de l'établissement.
- Mode local : le téléphone doit être sur le Wi-Fi de l'établissement ; le lien pointe vers l'adresse HTTPS locale du serveur (ex: `https://univia.ecole.local:47821/scanner/`).
- Mode cloud : le lien pointe vers `https://univiaschool.vercel.app/scanner/`.
- Le QR ne contient aucune donnée d'établissement ni identifiant ; il n'ouvre que l'application scanner.
- L'appairage se fait en ouvrant le scanner et en se connectant avec un compte de pointage (agent ou directeur) de l'établissement.
- Sur le serveur local, l'appairage est vérifié via `/api/setup/scanner/pair` avec le token de setup.
- Boutons : "Passer cette étape" (le rappel persistera dans l'accueil) et "Ouvrir le scanner".
- La confirmation du compte ne remplace pas un vrai scan de carte QR avec la caméra.

### Écran 7 — prise en main

Visite guidée courte, contextualisée par rôle et par mode :
1. accueil et file de travail ;
2. ajouter un étudiant / créer un dossier ;
3. enregistrer une opération métier (par exemple présence ou encaissement en environnement de démonstration) ;
4. consulter l'historique et les notifications ;
5. trouver l'aide et l'état de synchronisation.

La visite peut être ignorée, reprise et relancée depuis l'aide. Les exemples de démonstration doivent être synthétiques et ne doivent jamais créer de vraies écritures financières ou notifications.

### Écran 7 — prêt à travailler

Afficher le nom de l'établissement, le mode sélectionné, l'état de connexion, la dernière synchronisation (mode local) et le prochain geste recommandé. Le bouton principal ouvre l'espace de travail du compte authentifié.

## 4. États persistants et reprise

L'assistant doit être une machine à états persistante, pas une suite de composants dont l'état disparaît au redémarrage.

États minimum :
`welcome` → `license_pending` → `license_activated` → `mode_selected` → `local_server_verified` OU `cloud_verified` → `admin_activated` → `readiness_checked` → `scanner_setup` → `tour_completed` → `ready`.

Note : `scanner_setup` est facultatif ; l'état peut contenir `scanner: { status: "skipped", ... }` ou `scanner: { status: "paired", ... }`. L'ancien chemin `readiness_checked` → `tour_completed` reste valide pour la compatibilité ascendante.

- Enregistrer les étapes terminées et les identifiants non secrets nécessaires à la reprise.
- Ne pas stocker de clé de licence brute ; utiliser un jeton d'activation protégé / un état signé adapté au système.
- Un échec réseau conserve l'étape et permet un retry sûr.
- Les transitions doivent vérifier leurs préconditions côté serveur / service local, pas faire confiance à un booléen fourni par l'interface.
- Un changement d'établissement invalide la configuration locale précédente et exige un parcours d'activation distinct.

## 5. Licence et décisions commerciales

Décisions déjà validées :
- licence annuelle, liée à une seule école ;
- nombre de postes illimité dans l'établissement ;
- 30 jours de grâce après expiration, puis lecture seule ;
- l'accès aux données de l'école n'est jamais bloqué ;
- synchronisation et sauvegarde cloud incluses dans la licence ;
- prix définitif pour le pilote : 2 000 000 GNF/an/école (décision Patrick confirmée le 2026-12-30, #208).

La clé doit être liée à l'identité de l'établissement et vérifiée à l'activation ainsi qu'à la synchronisation quotidienne. La validation cryptographique offline (Ed25519) est adaptée au mode local, mais la révocation et la dernière date de vérification doivent rester visibles et traitées selon la politique de licence.

## 6. Tests requis

Toutes les données doivent être synthétiques.

| Scénario | Résultat obligatoire |
|---|---|
| Licence valide de l'école A | Activation pour A |
| Même licence utilisée par école B | Refus |
| Licence falsifiée / signature invalide | Refus |
| Licence révoquée | Refus ou politique de grâce explicitement appliquée |
| Licence expirée | 30 jours de grâce puis lecture seule, données accessibles |
| Mode cloud avec Internet | Connexion directe, aucun service local requis |
| Mode cloud sans Internet | État indisponible explicite, aucune fausse écriture locale |
| Mode local avec serveur LAN | Tous les postes voient la même source locale |
| Serveur local arrêté | Mode reste local ; aucun fallback cloud |
| Internet coupé en mode local | Travail local supporté continue |
| Internet rétabli | Sync reprenable, idempotente, sans écrasement inverse |
| Scanner installé et appairé (local) | Compte de pointage confirmé, baseUrl du serveur local |
| Scanner installé et appairé (cloud) | Compte de pointage confirmé, baseUrl cloud |
| Scanner ignoré au setup | Rappel visible dans l'accueil jusqu'à appairage |
| Crash pendant l'activation / sync | Reprise sans doublon |
| Redémarrage de l'application | Mode et étape conservés |
| Mauvais tenant / mauvais rôle | Refus d'accès |
| Visite guidée ignorée puis reprise | Progression conservée |

Les tests unitaires et d'intégration automatisés ne remplacent pas :
- build et packaging Tauri sur Windows réel ;
- installation et mise à jour sur machine Windows ;
- test LAN multi-postes avec pare-feu Windows ;
- vérification de sauvegarde / restauration ;
- tests d'accessibilité clavier et lecteur d'écran.

## 7. Hors périmètre et garde-fous

- Pas de mutation Supabase Production dans le cadre de cette UX.
- Pas de bascule automatique local ↔ cloud.
- Pas d'écriture locale offline pour le mode cloud tant que le mécanisme n'est pas spécifié et testé.
- Pas d'ouverture de la sync aux écoles avant authentification par jeton propre à chaque établissement ; ce point est déjà signalé par la livraison de la projection cloud.
- Pas de données réelles d'élèves, paiements ou notifications réels dans les scénarios de test.
- Ne pas annoncer l'application Windows comme installable tant que le build, l'installeur, le LAN et l'auto-update n'ont pas été vérifiés sur Windows.

## 8. Critère de sortie

L'issue #600 n'est terminée que lorsque les deux modes sont réellement opérationnels, que les scénarios ci-dessus sont testés et que les vérifications Windows réelles sont documentées. Preuve requise : tests, typecheck, lint et build exécutés et chiffrés (localement tant que la CI GitHub est bloquée par la facturation — ne jamais la déclarer verte sans exécution réelle). Une maquette ou une documentation seule ne suffit pas.

## 9. Livraison #639 (2026-12-30) et recette Windows réel

Livré en code : parité setup Web/Windows (mêmes étapes, libellés,
validations, résumé), shell hors ligne bundlé (`desktop/ui/offline.html`,
Cloud jamais simulé hors ligne, licence/révocation vérifiées localement),
service local autonome explicite (tâche système au boot sans session,
`scripts/install-univia-service.ps1`, configuration `install.json`),
migration explicite entre sources de vérité (paquet exporté vérifié,
manifeste SHA-256, enregistrement natif 7 jours, aucune bascule
automatique).

**Recette restant à Patrick sur Windows réel** (aucune preuve Linux ne la
remplace) : build NSIS/MSI, installation, premier démarrage en ligne et
hors ligne (câble/Wi-Fi coupé), choix Cloud (aucun SQLite démarré),
Local/Cet ordinateur (provisioning, LAN depuis un second poste, CA,
pare-feu privé), activation du démarrage autonome puis reboot sans
session, serveur dédié + service, export/vérification d'un paquet de
migration, changement de mode bloqué sans migration puis autorisé avec.
