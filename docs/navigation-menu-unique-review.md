# Navigation : menu latéral unique — trois cycles de review (2027-01-02)

Signalement Patrick : menus latéraux en doublon, entrées qui ne mènent
nulle part, endroits sans retour au dashboard.

## Cartographie (avant)
- Shell école : rail d'espaces 226 px + panneau de l'espace actif
  228 px côte à côte en desktop ; rail compact + feuille en mobile.
  Deux menus latéraux pour une seule navigation, et cliquer un espace
  ne naviguait pas (panneau seulement) : « on peut même pas rentrer
  dans le dashboard » depuis le rail.
- Paramètres ajoutait un troisième menu (sections) à côté des deux.
- Console plateforme : un seul menu, sain. Portails parent/élève :
  mini-shell lecture seule, sain. Legacy /dashboard : un menu.

## Correction
- UN menu latéral : espaces en sections, toutes les entrées du rôle
  visibles, « Aujourd'hui » en première entrée, marque = retour
  dashboard. Mobile : burger + tiroir unique, commande en bas.
- Reprise « où tu étais » dans la section Pilotage ; actions
  épinglées seulement si absentes du menu (zéro doublon).
- Graphe prouvé par `tests/navigation-menu-unique.test.ts` : 7 rôles
  × pilote on/off, hrefs uniques, chaque entrée = page réelle,
  espaces = partition exacte du menu, commande alignée, accueil en
  première entrée (Admissions pour le rôle admissions, redirigé par
  /dashboard).

## Cycle 1 — diff + captures 3 thèmes mobile/desktop
- Tiroir mobile translucide illisible (token sidebar + blur) :
  fond plein `surface` en mobile, recapture vérifiée.
- Desktop : un seul menu, sections lisibles, rien perdu.

## Cycle 2 — bugs/sécurité/données
- Suite complète : 2 assertions d'anciens tests pointaient l'ancien
  rail (`Espaces de travail`, `activeWorkspace.items`) : alignées
  sur le menu unique, intention inchangée.
- Aucune entrée ajoutée/retirée : partition prouvée par test.
- 1279/1279 tests, typecheck vert, lint fichiers touchés vert.

## Cycle 3 — dernière passe + E2E complet
- E2E redesign shell + tranche 2 : 7/7 (commande Ctrl-K, thèmes
  persistés, tiroir mobile, fiche élève, 3 thèmes).
- Build production vert avant déploiement connecteur Vercel.
