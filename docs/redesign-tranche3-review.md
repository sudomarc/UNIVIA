# Refonte disposition 2 — tranche 3 (scolarité, finances, classes, admissions, équipe) : trois cycles de review

Branche `feat/redesign-disposition2`, après tranche 2 (2877af4).
Périmètre : scolarité/comptabilité/finances (impayés, encaissement
en feuille, confirmation avant/après), classes/emploi du temps,
admissions, équipe/enseignants. Aucun merge, aucun déploiement :
le parent coordonne.

## Ce qui est livré

1. **Comptabilité — encaissement en feuille** : l'écran garde le
   registre des dépenses ; « + Encaisser » / « + Dépense » en
   en-tête. Feuille en 3 temps : saisie (recherche élève en liste
   cascade, frais, montant, date préremplie du jour, note, crédit
   étudiant conservé), **confirmation avant** (récapitulatif élève /
   frais / total des frais / date / montant reçu, « Rien n'est
   encore encaissé »), **reçu après** (anneau succès, montant,
   Encaisser un autre / Terminer). Le doublon reste une confirmation
   explicite dans l'étape 2. Même API tenant, aucune logique métier
   déplacée. Erreurs affichées dans la feuille ouverte, plus derrière.
2. **Validation comptable** : « Valider » unitaire ouvre désormais
   une confirmation avec récapitulatif (la masse confirmait déjà) ;
   rejet avec motif et files inchangés, lignes en cascade.
3. **Impayés** : squelette de chargement (plus « Chargement… »),
   erreur avec « Réessayer », lignes en cascade, ancienneté en
   pastille (rouge ≥ 30 j), montant en vert succès. Confirmation
   avant relance et envoi simulé honnête conservés.
4. **Classes** : liste des classes enfin visible (niveau/option,
   nombre de cours), compteurs animés, squelette, erreur avec
   réessai, « + Nouveau cours / + Nouvelle classe ».
   **Emploi du temps** : « + Créneau », salles derrière le menu …
   en feuille, formulaire créneau en feuille, actions de créneau
   dans le menu …, suppression confirmée en feuille (plus de
   `confirm()` natif), vide honnête avec action, CSS entièrement
   tokenisé (zéro couleur en dur), cibles 44 px, jours serif en
   Éditorial.
5. **Admissions** : catalogue public et workflows derrière le
   menu … en feuilles — l'écran reste la file des candidatures.
   Garde rôle `admissions_write` conservée dans la feuille.
   Compteurs animés, erreur avec réessai, squelette du dossier.
6. **Équipe / enseignants** : « + Inviter », squelette (l'état vide
   ne flashe plus pendant le chargement), erreur avec réessai et
   visible dans la feuille d'invitation ; « + Nouvelle séance »,
   affectations et cahier de texte en cascade.
7. **Finances annexes** (grilles de frais, échéanciers, moyens de
   paiement, bourses, paie enseignants, séances, crédit étudiant,
   scolarité/progression) : lignes en cascade, boutons « + »,
   squelette du registre de crédit.
8. **Tokens** : `SchoolWorkspace.module.css` ne garde que
   l'impression cartes QR (#ccc, #173B68) et la zone calme QR
   (#fff) ; squelette en opacité uniquement (plus de
   `background-position`) ; titres de panneau serif en Éditorial ;
   styles partagés récapitulatif/reçu ; token `--univia-on-danger`
   (boutons danger lisibles en Sombre).

## Cycle 1 — diff complet + captures

- Captures relues (compta 3 thèmes, feuille encaissement Sombre,
  confirmation Éditorial, classes Éditorial, admissions Clair,
  scolarité Sombre, mobile) : la feuille de saisie avait de grands
  vides verticaux — `.searchBar` (flex-basis 260px) et `.field`
  (170px), pensés pour des rangées, devenaient des hauteurs en
  colonne. Corrigé : recherche en rangée dans la feuille et
  `.manager > .field { flex: none }` dans le CSS partagé (les
  grilles `formGrid` ne sont pas affectées). Re-capture vérifiée :
  feuille compacte, tous les champs et le CTA visibles.
- Admissions : catalogue/workflows versés au-dessus de la file →
  feuilles derrière le menu … (capture avant/après : file d'abord).

## Cycle 2 — bugs, sécurité, données

- Erreurs invisibles derrière les modales corrigées : encaissement
  (notice « aucun élève » dans la feuille), emploi du temps
  (conflit horaire visible dans la feuille créneau/salles),
  invitation équipe (erreur dans la feuille, pas en double).
- Réouverture de la feuille d'encaissement après un doublon :
  l'état « confirmer malgré le doublon » est réinitialisé à
  l'ouverture, jamais hérité d'une saisie précédente.
- Aucune API nouvelle, aucun droit élargi : mêmes endpoints tenant
  (lookup, payments, validation, overdue), mêmes gardes serveur.
  La confirmation avant n'enregistre rien ; le reçu n'affiche que
  ce que le serveur a accepté. Données démo synthétiques seulement.
- Modules gelés pilote : rien dé-gelé, aucune entrée ajoutée.

## Cycle 3 — dernière passe + retest

- E2E démo tranche 3 **3/3** (encaissement complet saisie →
  confirmation → reçu → terminer, 0 appel Supabase ; validation
  unitaire = confirmation ; scolarité/classes/admissions/équipe
  3 thèmes + mobile feuille pleine largeur).
- Régression : tranche 2 + shell + démo existante relancés avec la
  tranche 3 : **14 verts**, 1 échec préexistant inchangé
  (« impact croisé » étudiant, bouton « Nouvelle demande » absent
  du portail étudiant actuel — signalé tranches 1-2, aucun fichier
  de la tranche impliqué).
- Retest après corrections cycles 1-2 : typecheck vert, captures
  refaites et relues.

## Preuves chiffrées (réellement exécutées)

- Unitaires : `npm test` **1224/1224** (dont 8 nouveaux
  `tests/redesign-tranche3.test.ts`).
- Typecheck `tsc --noEmit` vert ; lint fichiers touchés vert
  (`--max-warnings 0`).
- E2E Playwright démo synthétique : tranche 3 **3/3** ;
  régression tranche 2/shell/démo **14/15** (+1 préexistant).
- Build `npm run build` vert, pages statiques préservées.
- Captures desktop/mobile 3 thèmes relues visuellement.

## Limites honnêtes

- La page Comptabilité réelle et la démo empilent encore plusieurs
  sections (synthèse, rapport, files, impayés, obligations, moyens
  de paiement, échéanciers, bourses, opérations) : chaque section
  est harmonisée, mais leur regroupement en sous-espaces est un
  choix produit (tranche 5 / parent), pas fait ici pour ne perdre
  aucune fonctionnalité.
- Emploi du temps non atteint par la démo (pas d'écran démo) :
  prouvé par tests unitaires de source + typecheck, pas par E2E.
  À vérifier sur un vrai compte avec données synthétiques.
- Le reçu d'encaissement n'affiche pas de reste à payer : l'API
  lookup ne fournit pas le déjà-payé par frais, rien n'est inventé.
- Non testé sur vrai téléphone bas de gamme ni Windows/Tauri.

## Reste tranche 4-5

4. Paramètres par rôle, abonnement lecture seule, rapports,
   support, portails élève/parent lecture seule, notifications,
   compte ; audit tokens restant sur tout `src/components/schools`
   + portails (zéro couleur en dur hors impression/zone calme).
5. Polish : reprise Pilotage, actions épinglées, perf téléphone,
   captures finales, déploiement coordonné par le parent seulement.
