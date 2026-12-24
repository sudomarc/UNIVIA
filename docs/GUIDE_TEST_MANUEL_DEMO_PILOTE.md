# Guide de test manuel — Parcours de la démo pilote

**Issues liées :** #462 (guide), #463 (captures et légendes)
**Périmètre :** démo pilote uniquement, données **entièrement fictives**, aucun compte réel, aucun appel vers Supabase Production, aucun paiement ni envoi réel.
**Route :** `http://localhost:3000/demo/etablissement-1` (serveur de développement local).
**Captures de référence :** `qa-reports/demo-pilote/README.md`.

## Avant de commencer

- Ouvrir la route de démo dans un navigateur récent à une largeur d'au moins 1280 px.
- Vérifier le bandeau « Environnement de démonstration : les données de cet établissement sont fictives. »
- Si un essai précédent a modifié l'état, cliquer sur **Réinitialiser** dans le sélecteur de rôle de la démo pour repartir de l'état fictif initial.
- Aucune donnée d'élève réelle ne doit être saisie : utiliser uniquement les fiches fictives (`@demo1.univia.test`, matricules `D1-26-***`, codes `DEMO-QR-D1-26-***`).

## Parcours pas à pas

### 1. Repérer la carte QR d'un étudiant fictif

1. Dans le sélecteur de rôle de la démo, cliquer sur **Scolarité**.
2. Dans la navigation de l'établissement, ouvrir **Plus d'entrées de navigation**, puis **QR** (ou ouvrir directement `#registrar/qr`).
3. Repérer la ligne **Mamadou Diallo**, classe **Licence 1 Gestion**, matricule **D1-26-001**, code QR **`DEMO-QR-D1-26-001`**.
4. Descendre jusqu'au bloc **Impression** : la carte imprimable affiche le logo UNIVIA, le nom, le matricule et le code QR de l'étudiant fictif.

**Résultat attendu :** la carte QR fictive est lisible, le matricule et le code QR correspondent à la ligne du tableau, et le bouton **Imprimer** est présent. Aucun nom réel n'apparaît.

**En cas d'écart :** noter le rôle sélectionné, le matricule affiché, le texte du code QR, l'heure et l'URL exacte (`#rôle/écran`), ainsi qu'une capture de l'écran obtenu. Vérifier que le bouton **Réinitialiser** a bien été utilisé.

### 2. Effectuer le scan / pointage de la carte

1. Dans le sélecteur de rôle, cliquer sur **Direction** (ou **Agent de pointage**).
2. Ouvrir **Présences** dans la navigation (ou `#director/attendance`).
3. Cliquer sur **Pointer**.
4. Dans la fenêtre « Pointer une présence », choisir :
   - **Cours :** `Comptabilité générale · 4` ;
   - **Élève :** `Mamadou Diallo · DEMO-QR-D1-26-001` ;
   - **Date :** la date du jour ;
   - **Heure :** une heure de la matinée, par exemple `08:12` ;
   - **Statut :** `Présent` ;
   - **Motif / note :** `Scan QR (démo)`.
5. Cliquer sur **Enregistrer**.

**Résultat attendu :** le message « Présence enregistrée. » s'affiche ; la fenêtre se ferme ; la ligne `Mamadou Diallo · 08:12 · Présent · Scan QR (démo)` apparaît dans le tableau des pointages. Le pointage n'est pas doublé si la même opération est répétée pour le même élève, le même cours et la même date.

**En cas d'écart :** noter le message d'erreur exact, les valeurs saisies (cours, élève, date, heure, statut, motif), l'heure de l'essai et le nombre de lignes affichées avant et après l'action. Ne pas saisir de vraies données pour contourner l'erreur.

> Le scanner PWA (`/scanner/`) est réservé aux données réelles avec connexion agent : il n'est pas utilisé pour ce test de démo. Le pointage fictif ci-dessus reproduit le même effet métier sur état fictif.

### 3. Vérifier la présence enregistrée et son impact croisé

1. Rester sur l'écran **Présences** et contrôler la ligne créée à l'étape 2.
2. Changer de rôle via le sélecteur (**Direction** → **Agent de pointage** → **Scolarité**) sans recharger la page.
3. Revenir sur **Présences** : la présence fictive reste visible.

**Résultat attendu :** l'état fictif est partagé entre les rôles ; la ligne enregistrée demeure après changement de rôle et n'est pas perdue.

**En cas d'écart :** noter le rôle avant/après, l'heure, la présence ou l'absence de la ligne et le message affiché.

### 4. Vérifier la vue Direction (boîte d'actions)

1. Dans le sélecteur de rôle, cliquer sur **Direction**.
2. Ouvrir **Aujourd'hui** (ou `#director/dashboard`).
3. Lire le bloc **Maintenant** (« Décisions qui bloquent l'école ») puis la **Boîte d'actions** (« À traiter »).
4. Ouvrir **Rapports** dans la navigation (ou `#director/reports`) pour vérifier que les indicateurs chiffrés se trouvent là et non sur l'accueil.

**Résultat attendu :** l'accueil Direction affiche « Maintenant » et les demandes en attente triées par urgence puis ancienneté, sans KPI sur l'accueil ; les indicateurs et graphiques sont accessible dans **Rapports**. Les montants et noms affichés sont fictifs.

**En cas d'écart :** noter le nombre de demandes affichées, le titre du bloc « Maintenant », la présence éventuelle de KPI sur l'accueil, l'heure et l'URL exacte.

### 5. Contrôler la lecture seule étudiant et parent

1. Dans le sélecteur de rôle, cliquer sur **Étudiant**, puis sur **Parent**.
2. Observer les actions disponibles sur l'écran portail (`#student/portal`, `#guardian/portal`).

**Résultat attendu :** consultation uniquement (notes, informations, paiements en attente, présences / rapport mensuel) ; aucun bouton de demande, de justification, de paiement déclaré, de message ou d'autorisation de sortie.

**En cas d'écart :** noter le rôle, le libellé exact du bouton ou formulaire apparu, l'heure et une capture ; ne pas tenter de soumettre de donnée réelle.

## Compte rendu d'essai

Pour chaque écart : heure, rôle, écran (`#rôle/écran`), étape du guide, action effectuée, résultat attendu, résultat observé, capture. Joindre le compte rendu à l'issue ou à la revue de la démo ; aucune donnée personnelle réelle ne doit y figurer.
