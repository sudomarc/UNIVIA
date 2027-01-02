# Refonte disposition 2 — tranche 2 (parcours critiques) : trois cycles de review

Branche `feat/redesign-disposition2`, après tranche 1 (7ba1b3b).
Périmètre : connexion/setup, Aujourd'hui, élèves + fiche panneau,
présence QR, notes harmonisées (module gelé pilote non dé-gelé),
commande recherche élèves. Aucun merge, aucun déploiement : le
parent coordonne.

## Ce qui est livré

1. **Connexion / setup** : tokens marque (`--univia-brand-panel`,
   `--univia-on-brand`…), titres serif en Éditorial, cascade des
   champs, bouton pressable, erreur qui secoue (transform),
   transition d'étape au setup. Parcours licence → mot de passe
   inchangé fonctionnellement (aucune logique touchée).
2. **Aujourd'hui / Pilotage** : héros « Maintenant » = une prochaine
   action, chiffres comptés (`CountUp`) dans les pastilles et la
   file, cascade des demandes, squelettes de chargement, erreur
   avec « Réessayer », vide honnête, confirmation en toast,
   bouton « + Nouvelle demande ».
3. **Élèves + fiche** : `StudentPanel` par-dessus l'espace (tiroir
   droit desktop, feuille mobile), liste/filtre/page conservés,
   segments Scolarité (identité, contact, QR, actions en menu … :
   modifier, renouveler QR, archiver, supprimer) / Présence
   (pointages du jour via l'API tenant existante
   `/attendance?eleve=`) / Notes **hors pilote seulement**.
   Branché dans QrWorkspace (vraie liste direction, remplace la
   modale détail) et StudentManager (démo Vie scolaire).
   Boutons « + Nouvel élève / + Nouvel étudiant », menus … partout.
4. **Présence QR** : compteur compté, feedback anneau succès +
   vibration sur pointage manuel, cascade, squelette, erreur avec
   réessai. Scanner PWA conservé : ligne de scan en transform
   (plus de `top`), anneau succès et compteur qui pulse au scan,
   son + vibration existants inchangés, reduced-motion respecté.
5. **Notes** : grille harmonisée (tokens partagés, cascade des
   lignes), module toujours gelé hors navigation en pilote,
   segment Notes de la fiche absent en pilote.
6. **Commande élèves par nom** : « notes Mamadou », « présence … »,
   « fiche … » ou nom simple, via l'API tenant existante
   `GET /api/schools/{slug}/search` — gardes serveur prouvées par
   test : `resolveSchoolAccess` (tenant), rôle `academic_write`,
   entitlement module academic, rate-limit, filtres `school_id` +
   `is_demo` + non archivés sur chaque requête. Côté client, aucun
   appel pour comptable/enseignant/admissions/agent de pointage.
   En pilote, « notes <nom> » ouvre la fiche sur Scolarité (notes
   gelées, rien d'exposé). Lien profond `/qr?eleve=&segment=`.
   Au passage : le `href` élèves de /search pointait sur `/students`
   (route inexistante), corrigé vers la fiche.
7. **Audit tokens** : `SchoolWorkspace.module.css` (écrans métier),
   DashboardHome, login, setup — zéro couleur codée en dur hors
   zone calme QR (blanc obligatoire) et impression cartes QR
   (couleurs physiques conservées). Cibles 44 px, titres serif
   Éditorial.

## Cycle 1 — diff complet

- « notes » seul cherchait un élève nommé « notes » : intention
  page, aucune requête (test ajouté).
- Lint `set-state-in-effect` sur la recherche commande : résultats
  tagués par requête, état dérivé, plus de setState synchrone.
- Zone calme QR du setup repassée en blanc dans tous les thèmes
  (sinon QR illisible en Sombre).
- Cascade ActionInbox : classe `u-cascade` sur le `<ul>` (les
  lignes portent leur index), pas un wrapper inutile.
- Captures relues : dashboard Sombre/Éditorial, commande
  « notes Mamadou », fiche Sombre/Éditorial/mobile, login mobile
  Sombre — disposition stable, contrastes lisibles.

## Cycle 2 — bugs, sécurité, données

- Fiche : piège de focus Tab ajouté (modale), Échap, focus
  restauré à la fermeture, voile cliquable.
- Démo : la fiche ne rouvre plus toute seule au retour par le hash.
- Présence de la fiche : uniquement les pointages du jour de cet
  élève, via l'API existante gardée tenant + rôle ; aucune moyenne,
  aucun solde inventés dans la fiche (testé).
- Commande : requête débouncée 250 ms, résultats périmés ignorés
  (séquence + clé de requête), échec API = résultats locaux seuls,
  aucun nom cherché hors `academic_write` (matrice 7 rôles testée).
- Scanner : aucune logique de scan touchée, feedback seulement ;
  `prefers-reduced-motion` coupe anneau/pulse/cascade.

## Cycle 3 — dernière passe + retest

- E2E démo tranche 2 **4/4** (commande notes → fiche segment
  Notes → Présence → Scolarité → fermeture liste conservée ;
  filtre conservé ; Aujourd'hui/Présence/Notes 3 thèmes desktop +
  mobile ; login 3 thèmes cookie + setup premier écran).
- Régression : shell tranche 1 **3/3**, démo existante **4/4**
  hors « impact croisé » étudiant qui échoue avant la refonte
  (signalé tranche 1, aucun fichier de la tranche impliqué).
- Retest après corrections cycles 1–2 : unitaires tranche 2 7/7,
  E2E tranche 2 4/4 relancés verts.

## Preuves chiffrées (réellement exécutées)

- Unitaires : `npm test` **1216/1216** (dont 7 nouveaux
  `tests/redesign-tranche2.test.ts`).
- Typecheck `tsc --noEmit` vert ; lint fichiers touchés vert
  (`--max-warnings 0`).
- E2E Playwright démo synthétique : tranche 2 **4/4**, tranche 1
  **3/3**, demo1 **4/4** (+1 échec préexistant hors refonte).
- Build `npm run build` vert, `/login`, `/setup`,
  `/demo/etablissement-1` toujours statiques (○).
- Captures desktop/mobile 3 thèmes relues visuellement.

## Limites honnêtes

- Segment Notes de la fiche = porte vers l'écran Notes, pas les
  notes de l'élève dans le panneau : aucune API « notes d'un
  élève » sûre n'existe, et le module est gelé en pilote. À
  construire au dégel, avec ses gardes.
- Présence de la fiche = pointages du jour seulement (l'API
  attendance est bornée par date) ; pas d'historique long.
- La vraie liste élèves direction vit sur /qr ; StudentManager
  n'est atteint en réel que par des branches mortes de school-life
  (constat, hors tranche) — le panneau y est branché pour la démo
  et le jour où la liste y revient.
- Scanner PWA : thème de l'app non partagé (PWA autonome sombre) ;
  feedback amélioré, pas de Clair/Éditorial dedans.
- Non testé sur vrai téléphone bas de gamme ni Windows/Tauri ;
  transform/opacity + reduced-motion sont la garantie actuelle.

## Reste tranches 3–5

3. Finances/Comptabilité + impayés dans la disposition (flux
   d'actions, encaissement en feuille, tokens).
4. Administration/Paramètres/Équipe/Rapports/Assistance, audit
   tokens restant, titres serif partout.
5. Polish : reprise « où tu étais » Pilotage, actions épinglées
   par rôle, perf téléphone bas de gamme, captures finales,
   déploiement coordonné par le parent seulement.
