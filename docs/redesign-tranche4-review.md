# Refonte disposition 2 — Tranche 4 : paramètres, abonnement, rapports, support, portails, notifications, compte

Branche `feat/redesign-disposition2`, après tranche 3 (`28eda9b`).
Règles tenues : un sujet par écran, menus …, bouton +, feuilles,
animations transform/opacity (`prefers-reduced-motion` respecté par
les primitives), 3 thèmes Clair/Sombre/Éditorial, aucune
fonctionnalité perdue, modules gelés pilote non exposés, données
synthétiques seulement, français simple, cibles 44 px.

## Livré

- **Audit tokens complet** `src/components/schools` + portails
  (lien parent, candidature, barre démo) : zéro couleur en dur.
  Nouveaux tokens `--univia-tone-*` (navy, blue, teal, gold, slate,
  red, gray, indigo, green) + `--univia-on-tone`, définis en Clair
  (valeurs historiques) et éclaircis en Sombre ; Éditorial hérite du
  Clair. Exceptions justifiées, verrouillées par test :
  - carte QR physique (`QrCardsWorkspace`) : couleurs constantes,
    l'aperçu écran = la carte imprimée (avant : encre du thème
    illisible sur blanc en Sombre, corrigé) ;
  - impression cartes QR + zone calme QR (`SchoolWorkspace`) ;
  - pastilles d'aperçu des thèmes (`ThemeSelector`) : un aperçu
    tokenisé changerait avec le thème actif.
- **Paramètres par rôle** (`SettingsHub`) : CSS entièrement
  tokenisé (25 couleurs en dur → 0), cascade des bannières et de la
  navigation, transition d'écran au changement de section, titres
  serif Éditorial, recherche 44 px. Rôles inchangés : direction/admin
  tout, comptable licence + données en lecture, scolarité année,
  autres personnels → Mon compte. Thème dans Mon compte/Apparence.
- **Abonnement lecture seule** (`SubscriptionWorkspace`) : confirmé
  sans aucune écriture (seul « Actualiser » au menu …), quotas en
  compteurs animés sur valeurs réelles, cascade quotas/modules/
  factures, erreur + « Réessayer ».
- **Rapports** (`ReportsWorkspace`, `RoleKpiSection`) : compteurs
  élèves/classes/enseignants, cascade rapports financiers et liste,
  vide financier en `EmptyState`, erreur + « Réessayer ».
- **Support** (`SupportWorkspace`) : « + Nouvelle demande »,
  squelette des demandes (l'état vide flashait), erreur +
  « Réessayer » visible aussi dans les feuilles ticket/incident,
  cascade tickets/incidents.
- **Notifications** (`NotificationCenter`) : erreur + « Réessayer »,
  cascade, squelettes annoncés (`role="status"`).
- **Compte** (`AccountWorkspace`) : transition d'écran, thème gardé,
  sections selon le rôle inchangées.
- **Portails élève/parent lecture seule** (`StudentPortal`,
  `ParentSpace`, `GuardianResults`, `GuardianMonthlyReports`) :
  consultation uniquement confirmée (aucune écriture), squelettes au
  lieu de « Chargement… », cascade des cartes, total payé en
  compteur, réessai parent, champs 44 px, titres serif Éditorial.
- **Structure LMD** (`AcademicStructureWorkspace`) : cascade des
  listes, squelette annoncé. Barre démo tokenisée, boutons 44 px.

## Cycle 1 — relecture du diff + captures

Captures démo 3 thèmes, desktop + mobile, relues visuellement
(11 PNG) : paramètres sombre/éditorial/mobile, abonnement clair,
rapports sombre, support clair, notifications éditorial, compte
sombre, portail élève mobile sombre/éditorial, portail parent mobile
clair. Navigation active or + texte foncé lisible en Sombre, tons
d'icônes visibles dans les 3 thèmes.

Constat corrigé : paires libellé/valeur collées dans l'abonnement
(« Cycle de facturationMensuel ») — `.editorGrid > div` empilé en
grille ; re-capture vérifiée.

## Cycle 2 — bugs, sécurité, données

- Lecture seule prouvée par test de source : abonnement et portails
  sans aucun appel d'écriture (`POST/PATCH/PUT/DELETE`), mention
  « lecture seule » / « Consultation uniquement » présente.
- Audit tokens verrouillé par test : toute nouvelle couleur en dur
  dans `schools` ou les portails fait échouer la suite, exceptions
  listées nommément.
- Aucune API, aucun contrat, aucun module gelé touché ; données
  démo synthétiques, 0 requête Supabase assertée en E2E.
- Erreurs d'accolades dans les styles cascade des portails et de la
  structure, attrapées par `tsc`, corrigées avant livraison.

## Cycle 3 — retest complet

- Unitaires : **1230/1230** (`npm test`), dont 6 nouveaux
  `tests/redesign-tranche4.test.ts`.
- E2E démo `e2e/tests/redesign-tranche4.spec.ts` : **3/3**
  (paramètres 3 thèmes + abonnement lecture seule + compte/thème ;
  rapports/support « + Nouvelle demande »/notifications ; portails
  élève/parent mobile 3 thèmes). Régression tranches 2+3+shell
  relancée : **10/10 verts**.
- `tsc --noEmit` vert, eslint fichiers touchés vert, `npm run build`
  vert (pages statiques préservées).

## Limites

- Portails réels (compte élève/parent connecté) non testés : démo
  synthétique + tests de source seulement.
- Pas de test vrai téléphone bas de gamme ni Windows/Tauri.
- La page Comptabilité empile encore plusieurs sections harmonisées
  mais non regroupées en sous-espaces (tranche 5 / décision parent).

## Reste tranche 5 (polish)

Reprise Pilotage « où tu étais », actions épinglées par rôle,
regroupement des sections Comptabilité, perf téléphone bas de
gamme, captures finales, déploiement coordonné par le parent.
