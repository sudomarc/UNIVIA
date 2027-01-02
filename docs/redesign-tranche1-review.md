# Refonte disposition 2 — tranche 1 (socle) : trois cycles de review

Choix Patrick 2027-01-02 : disposition 2, commande centrale + espaces
de travail. Branche `feat/redesign-disposition2` depuis `origin/main`
481a3cd. Périmètre strict : thèmes, primitives d'animation, shell,
menus/feuilles/panneaux, sélecteur de thème. Aucun écran métier
touché au-delà du shell, des tokens et de Paramètres/Mon compte.
Aucun déploiement, aucun merge : le parent coordonne.

## Ce qui est livré

1. **Thèmes Clair / Sombre / Éditorial / Système** par tokens
   (`html[data-theme]` dans `globals.css`, identité bleu nuit #173b68
   + or #d9a441 gardée, or en accent en Sombre, serif + papier chaud
   en Éditorial). Choix persisté par utilisateur : localStorage à clé
   hachée par compte (jamais l'e-mail en clair) + cookie anti-flash lu
   par un script inline dans le layout (guide Next.js
   preventing-flash) — pas de `cookies()` serveur, le site reste
   statique (build : `/demo/etablissement-1`, `/login` en ○).
   Défaut Clair : rien ne change sans choix explicite. Sélecteur dans
   Mon compte et Paramètres → Mon compte (radiogroup, flèches).
2. **Primitives d'animation** : tokens motion + classes
   `u-motion-screen/panel/sheet/menu/dialog/toast`, `u-cascade`
   (45 ms, plafonnée), `u-pressable`, composants `ScreenTransition`,
   `Cascade`, `CountUp`, `Pressable`, `Panel`, `Toast`
   (`src/components/ui/motion.tsx`), `Skeleton` existant conservé.
   Transform/opacity uniquement, `prefers-reduced-motion` partout.
3. **Shell disposition 2** : rail d'espaces (Pilotage, Élèves &
   académique, Présence — scanner QR inclus, Finances, Administration,
   Rapports, Assistance selon rôle), dérivé de `school-navigation`
   sans perdre ni ajouter d'entrée (prouvé par test, 7 rôles × pilote
   on/off, modules gelés exclus). Panneau de l'espace actif en colonne
   desktop, feuille montante mobile ; espace à une entrée =
   navigation directe (scan 1 tap). Barre de commande permanente
   « Que veux-tu faire ? » (topbar desktop ⌘K/Ctrl-K, barre basse
   mobile), résultats réels : intentions (« notes », « présence »,
   « impayés », « scanner », « thème »…) + pages du rôle, une
   intention n'existant que si sa route est dans la navigation du
   rôle. Clavier complet : flèches, Home/End, Entrée, Échap, Tab
   piégé, `aria-activedescendant`, focus restauré. Mobile : rail
   compact 60 px (maquette), cibles ≥ 44 px.
4. **Menus … / feuilles / panneaux harmonisés** : ActionMenu (menu
   tokenisé + primitive, déclencheur 44 px), Modal (voile tokenisé,
   fermeture 44 px), Button (primaire sur `on-primary`, sm 44 px),
   popovers compte/notifications sur tokens. Aucun contrat cassé.

## Cycle 1 — diff complet

Relu : les 21 fichiers du diff. Corrections apportées :

- Libellé du rail « Élèves & académique » tronqué à 208 px → rail
  226 px (capture avant/après vérifiée).
- Focus restauré après fermeture de la commande vers la barre
  visible (desktop ou mobile), pas vers un élément caché.
- Feuille d'espace ouverte seulement sur mobile (sinon état fantôme
  au redimensionnement) ; `aria-expanded` cohérent.
- `CountUp` : valeur finale en `sr-only`, animation `aria-hidden`
  (avant : valeur invisible pour les lecteurs d'écran).
- Sélecteur de thème : navigation flèches du radiogroup.
- Isolation par compte : un compte sans choix propre retombe sur le
  défaut Clair, jamais sur le thème du compte précédent (appareil
  partagé). Le cookie anti-flash peut donc montrer brièvement
  l'ancien thème avant que le shell applique celui du compte —
  compromis assumé, documenté.
- `AGENTS.md` régénéré par `next dev` retiré du diff (hors tranche).

## Cycle 2 — bugs, sécurité, données

- Cookie thème malformé (`%` invalide) : `parseThemeCookie` ne lève
  plus ; script anti-flash en liste blanche stricte (4 valeurs),
  aucune injection possible via cookie/localStorage falsifié.
  CSP existante déjà `script-src 'unsafe-inline'` : aucun
  élargissement.
- Commande : les extras de navigation gelés ou en doublon sont
  filtrés avant le rail ET la commande (avant : la commande pouvait
  recevoir un extra gelé passé par un appelant).
- Intentions bornées par rôle, prouvé par test : le comptable n'a ni
  « scanner » ni « notes », le directeur « impayés » → Rapports
  (pas de comptabilité individuelle), l'agent de pointage
  « scanner » → Aujourd'hui (son scanner y vit ; Présences/QR le
  redirigent, comportement existant inchangé).
- Palette : Tab piégé dans la modale, résultat actif défilé en vue
  au clavier, feuille mobile focalisée à l'ouverture.
- Aucune donnée élève cherchée par la commande (fiches par nom =
  tranche 2, avec ses gardes d'accès) ; aucun secret, aucune vraie
  donnée dans les tests (démo synthétique).
- Contrastes Sombre/Éditorial vérifiés sur les tokens du shell ;
  les écrans métier gardent des couleurs codées en dur (voir limites).

## Cycle 3 — dernière passe + retest

- E2E démo existants relancés : 4 échecs initiaux. Deux causes :
  disposition (Admissions/Classes désormais derrière leur espace,
  Finances en navigation directe) et titres périmés (« Vue
  générale », « Situation financière » → « Aujourd'hui », antérieurs
  à la tranche). Spec adapté à la disposition 2 : **7/7 verts**
  (4 démo + 3 nouveaux shell/thème/commande), hors « impact croisé »
  étudiant qui échoue avant la tranche (`Nouvelle demande` absent du
  portail étudiant actuel, aucun fichier de la tranche impliqué) —
  à traiter hors refonte, signalé au parent.
- Captures desktop Clair/Sombre/Éditorial, commande « impayés »,
  mobile + feuille d'espace relues visuellement.
- Retest complet après corrections des cycles 1–2 (voir preuves).

## Preuves chiffrées (réellement exécutées)

- Unitaires : `npm test` **1209/1209** (dont 10 nouveaux
  `tests/redesign-tranche1.test.ts`).
- Typecheck : `tsc --noEmit` vert. Lint fichiers touchés : vert
  (`--max-warnings 0`).
- E2E Playwright (démo, données synthétiques, 0 appel API réel
  asserté) : `redesign-shell.spec.ts` **3/3** (Ctrl-K + intention +
  clavier ; thème appliqué/persisté après reload dans les 3 thèmes ;
  mobile rail + commande + feuille) ; `demo1-workspace.spec.ts`
  **4/4** hors impact croisé préexistant.
- Build : `npm run build` vert, pages statiques préservées.

## Limites honnêtes

- Écrans métier non retouchés : en Sombre/Éditorial, leurs couleurs
  codées en dur (dégradés bleu nuit, boutons blancs sur or, titres
  non serif) restent celles de Clair. Le shell, les menus, les
  feuilles et Paramètres/Mon compte sont corrects dans les 3 thèmes.
  L'audit tokens écran par écran est le travail des tranches 2–4.
- Commande sans recherche d'élèves par nom (« notes Aïcha » de la
  maquette) : intentions + pages seulement, par sécurité d'accès.
- « notes » pour le directeur en mode pilote : module gelé, donc
  aucune intention — honnête, mais à revoir au dégel.
- Panneau Pilotage quasi vide (une entrée) : la disposition le veut,
  le contenu « reprendre » arrive avec l'écran Aujourd'hui tranche 2.
- `Panel`/`CountUp` livrés comme primitives, consommés en tranche 2
  (fiche élève, compteurs) ; `Toast` déjà utilisé par le sélecteur.
- Thème non persisté côté compte serveur : par appareil + par compte
  local. La synchro multi-appareils demanderait une colonne profil
  (décision parent/Patrick, migration).
- Non testé sur vrai téléphone bas de gamme ni Windows/Tauri ;
  animations transform/opacity et reduced-motion sont la garantie
  actuelle.

## Tranche 2 doit faire

1. Parcours critiques dans la disposition : connexion/setup,
   Aujourd'hui (reprendre + prochaine action), élèves + fiche en
   panneau (primitive `Panel`, segments Notes/Scolarité/Présence),
   présence QR guidée plein écran, notes.
2. Commande : recherche d'élèves par nom avec gardes par rôle
   (API tenant, jamais de donnée hors établissement), ouverture
   fiche au bon segment.
3. Audit tokens des écrans touchés (3 thèmes prouvés par captures
   mobile + desktop), titres serif Éditorial, contrastes Sombre.
4. E2E fonctionnels + visuels des parcours, trois cycles de review,
   puis seulement déploiement coordonné par le parent.
