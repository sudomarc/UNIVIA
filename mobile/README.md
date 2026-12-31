# UNIVIA — application mobile

Application Android/iOS dédiée au pointage scolaire QR. Le serveur reste l'autorité pour l'identification de l'élève, le choix du cours et la validation de chaque présence.

## Parcours agent

- **Connexion** : authentification Supabase ; chaque appel API utilise le JWT de la session.
- **Scanner (écran par défaut)** : lecture QR avec la caméra arrière. L'agent n'a pas à sélectionner une classe ou une séance ; le backend identifie le contexte applicable à partir de la carte et des règles horaires.
- **Confirmation** : une prévisualisation présente les informations disponibles. L'agent confirme explicitement chaque pointage ; seul le retour serveur permet d'afficher CONFIRMÉ.
- **Scan continu facultatif** : après une confirmation serveur réussie, la caméra se réactive automatiquement. Les doublons, erreurs, ambiguïtés et scans hors ligne ne déclenchent pas la reprise automatique.
- **Commandes caméra** : flash/torche et zoom numérique lorsque le matériel les prend en charge.
- **Retour d'action** : vibration courte lors d'une confirmation ou d'un résultat nécessitant l'attention de l'agent.
- **État du serveur** : une barre supérieure indique si l'API est joignable. Ce contrôle vérifie l'accès au backend, pas simplement la présence d'un réseau Wi-Fi.
- **File hors ligne** : les tentatives non validées sont conservées localement en EN ATTENTE. La synchronisation automatique reprend les éléments qui disposent déjà d'un cours attribué ; ils ne deviennent confirmés qu'après réponse du serveur.
- **Reprise hors ligne après redémarrage** : après un contexte serveur valide, l'identifiant du compte et le slug d'établissement sont conservés dans SecureStore pour attribuer une origine aux prochains scans locaux. Ce cache minimal n'accorde aucun droit et ne confirme aucune présence ; un refus serveur 401/403 ou un contexte d'établissement absent bloque la mise en file. La reconnexion reste soumise au serveur.
- **Scans hors ligne sans cours** : ils ne sont jamais affectés arbitrairement à une séance. Un scan connecté ultérieur est une nouvelle opération enregistrée séparément ; il ne résout pas automatiquement l'ancien scan.
- **Accueil agent** : résumé des pointages conservés localement sur l'appareil et raccourci vers le scanner.
- **Historique** : les 20 dernières entrées locales, filtrables par élève/QR, cours, date et statut. Ce n'est pas un registre global des présences de l'établissement.
- **Compte** : accès aux informations de base et déconnexion.

## Inventaire et limites hors ligne

- **Écriture disponible hors ligne** : uniquement les tentatives de pointage QR déjà rattachées à un cours par le serveur. Le serveur demeure l'autorité finale ; une entrée locale reste EN ATTENTE jusqu'à une confirmation serveur explicite.
- **Écritures non disponibles hors ligne** : connexion, aperçu/validation de carte et toute opération qui nécessite un nouveau contexte de cours. Un contexte minimum déjà validé peut seulement identifier l'origine locale (compte + établissement), jamais autoriser ou confirmer un pointage.
- **Lectures** : Accueil et Historique affichent la file locale du scanner. Le contexte des cours et le tableau de bord nécessitent le réseau et ne sont pas mis en cache.
- **Résolution du scanner** : un doublon confirmé par l'API est considéré comme déjà synchronisé ; un QR définitivement invalide reste rejeté ; une session 401 reste réessayable ; un refus 403 met l'entrée en quarantaine et arrête le lot ; les erreurs transitoires conservent les entrées en attente. Un scan sans cours ou d'une autre origine n'est jamais réaffecté automatiquement. Il n'existe pas encore d'interface de résolution manuelle des éléments en quarantaine.
- **Rétention actuelle** : aucun délai d'expiration automatique ni limite de taille n'est appliqué aux entrées locales ; elles sont conservées jusqu'à la déconnexion explicite ou l'effacement des données de l'application. À la déconnexion, l'agent est averti, les clés et données chiffrées, les anciennes files et l'identité mise en cache sont purgées. Une durée de rétention métier reste à approuver avant d'en définir une.
- **Données hors ligne hors scanner** : aucun autre parcours métier mobile ne lit ou n'écrit actuellement de données mises en cache. Ces parcours devront être inventoriés et recevoir une stratégie de conflit et de rétention avant d'être activés hors ligne.

## Principes de sécurité et de cohérence

- Aucun pointage n'est affiché comme confirmé sur la seule base d'un enregistrement local.
- Si l'écriture locale d'un scan hors ligne échoue, l'application affiche une erreur et ne prétend pas que le scan a été conservé. Si le serveur a déjà confirmé une présence, cette confirmation reste affichée même si sa copie secondaire dans l'historique local échoue.
- Les données de file chiffrées et migrées sont validées entrée par entrée. Un format invalide bloque l'accès à la file sans la remplacer par une file vide ; une migration invalide conserve sa source legacy pour permettre une récupération ultérieure.
- Les réponses d'accès refusé (403), de session expirée (401) et de requête invalide (400/404 non métier) ne sont pas transformées en pointages hors ligne.
- Lors d'un rejeu, un refus d'accès serveur (403) isole le pointage local et arrête le lot ; les éléments suivants ne sont pas envoyés pendant ce passage. Une session expirée (401) laisse le pointage en attente pour permettre une nouvelle tentative après reconnexion. La révocation n'annule ni ne valide rétroactivement les données locales.
- À la déconnexion explicite, l'application avertit l'agent puis révoque la clé locale et supprime l'historique chiffré, les files legacy et la date de synchronisation. Les pointages en attente non synchronisés sont alors perdus sur cet appareil ; les présences déjà confirmées sur le serveur restent intactes.
- L'identité minimale mise en cache pour la reprise après redémarrage est supprimée avec la file lors de la déconnexion.
- Un doublon renvoyé par le serveur est traité comme une présence déjà enregistrée, pas comme une nouvelle présence.
- Les scans sans cours identifié restent en attente et ne sont jamais rejoués sur une séance ultérieure par supposition. Un nouveau scan en ligne n'est pas assimilé à l'ancien : aucune association implicite ni résolution silencieuse n'est faite.

## Structure

~~~text
mobile/
  App.tsx                         Shell, connexion, état serveur et onglets
  src/
    screens/
      LoginScreen.tsx             Connexion
      AccueilScreen.tsx           Activité locale de l'agent
      ScannerScreen.tsx           Caméra, prévisualisation et confirmation
      HistoriqueScreen.tsx        Historique local, filtres et synchronisation
    services/
      api.ts                      Appels API backend
      auth.ts                     Session Supabase
    store/
      scan.ts                     Persistance locale + orchestration
    lib/
      scanStatus.ts               Mapping des réponses serveur
      queue.ts                    File hors ligne (logique pure)
    tests/                        Tests unitaires de la file, des états et de la config
~~~

## Commandes

~~~bash
cd mobile
npm ci
npx expo start
npm run typecheck
npm test
npm run lint
~~~

## Configuration

Copier mobile/.env.example vers .env, puis définir :

- EXPO_PUBLIC_SUPABASE_URL
- EXPO_PUBLIC_SUPABASE_ANON_KEY
- EXPO_PUBLIC_API_BASE_URL

La clé Supabase service_role ne doit jamais être incluse dans l'application mobile.

## Limites de vérification

Les tests unitaires ne remplacent pas un essai sur téléphone réel. Avant diffusion, vérifier sur appareils Android et iOS ciblés : persistance de la clé SecureStore et de la file après redémarrage, chiffrement/déchiffrement natif, fermeture forcée pendant une écriture et un rejeu, reconnexion/reprise sans doublon, révocation serveur avec file en attente, purge au logout, caméra/flash/zoom/vibration et scan continu.
