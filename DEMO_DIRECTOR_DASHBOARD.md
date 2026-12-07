# Maquette Dashboard Directeur — UNIVIA

## Contexte

Cette maquette constitue la **livraison Phase 2 (dashboard directeur)** de la refonte UX/UI du dashboard UNIVIA, conformément à la mission. Elle est proposée dans un **espace de démonstration isolé** et ne modifie aucune donnée de production, aucune route existante, ni aucun comportement actuel.

## Lien vers la maquette

Route isolée (démo, données fictives) :

```
http://localhost:3000/demo/dashboard-directeur
```

Build de production : la route `/demo/dashboard-directeur` est générée en statique lors de `npm run build`.

## 1. Principaux changements UX/UI

### A. En-tête (header)

- **Message de bienvenue personnalisé** : nom de l'utilisateur connecté, rôle, nom de l'établissement et année académique active.
- **Barre de recherche globale** : placeholder invitant à rechercher un étudiant, une classe ou un paiement (préfigure la palette de commandes Ctrl+K).
- **Notifications avec pastille** : badge chiffré sur la cloche (ex. 4 non lues), corrigant l'absence de pastille actuelle.
- **Menu de profil** : paramètres, support, déconnexion — la déconnexion sort de la topbar pour entrer dans le menu profil (gain d'espace, cohérence).

### B. Section prioritaire : « À traiter d'abord »

File de tâches opérationnelles inter-modules, chaque élément précisant :
- le problème (ex. 7 candidatures en attente, 12 impayés, 3 cours sans appel) ;
- le niveau de priorité (pastille couleur : haute / moyenne / faible) ;
- une action directe avec libellé de bouton.

Chaque carte est **cliquable** et mène au module concerné (lien vers la route métier existante).

### C. Indicateurs de performance (KPI)

4 indicateurs utiles au directeur, sans répétition :
- Effectif étudiant.
- Inscriptions en cours.
- Situation financière (solde net en GNF).
- Taux de présence.

Chaque KPI affiche une tendance visuelle sobre (point coloré + libellé de variation) lorsque une donnée de comparaison existe.

### D. Vue financière

Encaissements, dépenses, solde net, retards de paiement — affichés sur une ligne de 4 mini-cartes avec micro-graphique en barre, puis un tableau récapitulatif. Le sous-titre « Dépenses » n'est plus erroné (plus de confusion avec « Total des encaissements »).

### E. Activité récente

Flux d'événements : nouvelles inscriptions, paiements enregistrés, candidatures validées, actions de l'équipe.

### F. Actions rapides

6 raccourcis : nouvelle inscription, enregistrer un paiement, ajouter un membre, consulter les candidatures, voir les rapports, gérer les présences.

## 2. Navigation proposée

### Desktop (5 à 6 entrées principales)

1. Accueil
2. Étudiants (admissions, dossiers, cartes QR)
3. Enseignement (structure LMD, filières, cours, présences)
4. Finances (comptabilité, abonnement)
5. Équipe
6. Réglages

Le support et la déconnexion sont accessibles depuis le menu de profil (plus de bouton déconnexion isolé en topbar).

### Mobile

- Barre d'onglets inférieure (5 onglets : Accueil, Étudiants, Finances, Équipe, Plus) pour un accès au pouce.
- Sidebar hors-canvas conservée pour les écrans intermédiaires.
- Pas de réduction simple du desktop : hiérarchie réorganisée, cartes compactes, cibles tactiles 44 px préservées.

Aucune fonctionnalité existante n'est supprimée sans identification de son rôle et de son emplacement futur (voir section problèmes techniques ci-dessous).

## 3. Comparaison : interface actuelle vs proposition

| Domaine | Actuel | Proposition |
|---------|--------|-------------|
| En-tête | Titre de vue + filtres contextuels | Bienvenue personnalisé, établissement, année académique, recherche globale, notifications avec pastille, menu profil |
| Compteurs | 4 compteurs répétés (registrar), solde net doublé (directeur) | 4 KPI uniques, utiles, non répétés |
| Sous-titre « Dépenses » | Affiche incorrectement « Total des encaissements » | Corrigé : « Dépenses » |
| Notifications | Cloche sans pastille | Pastille chiffrée des non lues |
| Déconnexion | Bouton direct en topbar | Dans le menu de profil |
| Vocabulaire | Incohérent (« Gestion universitaire », « Élèves », « Vie scolaire »…) | 5 entrées harmonisées |
| Recherche | Filtres par date/classe/cours uniquement | Recherche globale étudiant / classe / paiement |
| État d'action | Liste de compteurs sans action | File « À traiter d'abord » avec actions directes |
| Mobile | Rétrécissement du desktop | Barre d'onglets inférieure, cartes compactes, actions au pouce |
| Données | Données réelles API | Maquette avec données de démonstration identifiées |

## 4. Composants réutilisés et nouveaux composants

### Réutilisés (design tokens et conventions existants)

- Tokens CSS : `--univia-navy`, `--univia-navy-deep`, `--univia-accent` (or), `--univia-success/warning/danger/info`, `--univia-border`, `--univia-surface`, `--univia-shadow-sm`, `--vc-touch` (44 px), typographie Inter, `formatGnf` (GNF).
- Composants d'interface existants : boutons primaires/outline, pastilles de statut, cartes, tableaux, avatars, skeletons (convention), menu profil clavier accessible (modèle `Shell.tsx`).
- Icônes SVG inline existantes (style traits 1.8px, stroke linecap round).

### Nouveaux composants nécessaires (cette maquette)

- `src/components/dashboard/DirectorDashboard.tsx` — maquette complète du dashboard directeur.
- `src/components/dashboard/DirectorDashboard.module.css` — langage visuel de la maquette.
- `src/app/demo/dashboard-directeur/page.tsx` — route d'hébergement isolée.

## 5. Problèmes techniques / fonctionnels identifiés

1. **Données de démonstration uniquement** : la maquette n'est connectée à aucune API. Les chiffres (7 candidatures, 12 impayés, etc.) sont des fixtures synthétiques clairement identifiées par une bannière « DEMO » et un pied de page. L'intégration définitive nécessitera des API réelles (admissions impayés, présences non faites, notifications non lues) qui n'existent pas encore toutes sous cette forme agrégée pour le directeur.

2. **Routes cibles des cartes « À traiter d'abord »** : les liens (`/ism-conakry/admissions`, `/ism-conakry/accounting`, etc.) pointent vers des routes existantes (`/[slug]/admissions`, `/[slug]/accounting`, etc.) mais le slug est en dur dans la maquette. À intégrer avec le slug dynamique de l'établissement connecté.

3. **Palette de commandes Ctrl+K** : une recherche existe déjà dans `SchoolShell` (recherche de pages par rôle), mais pas de recherche globale étudiant/paiement ni d'actions lancées depuis la palette. À développer en Phase 3.

4. **Bouton d'action global « + »** : non encore implémenté, à prévoir dans l'en-tête.

5. **Middlewares** : la route `/demo/dashboard-directeur` n'est pas protégée par le middleware (conforme à un espace de démo public). L'intégration dans le dashboard protégé nécessitera la résolution de compte scolaire.

6. **Aucune donnée de production modifiée** : aucune migration Supabase, aucune donnée réelle, aucun `service_role` n'est utilisé.

## 6. Critères de validation (état actuel)

- [x] Le directeur identifie immédiatement les actions prioritaires (section « À traiter d'abord »).
- [x] Les informations ne sont pas répétées (4 KPI uniques, solde net affiché une fois).
- [x] Chaque indicateur possède une utilité claire.
- [x] Les accès aux modules sont évidents (cartes cliquables, actions rapides, navigation).
- [x] La version mobile est réellement exploitable (barre d'onglets inférieure, cartes compactes, cibles 44 px).
- [x] L'identité visuelle UNIVIA est conservée (navy + or, statuts, GNF).
- [x] Les composants respectent les conventions existantes (typecheck, lint, build verts).
- [x] Aucun comportement existant n'est cassé (aucune route existante modifiée).
- [x] La proposition peut être évaluée avant intégration définitive (route isolée `/demo/dashboard-directeur`).

## 7. Phase suivante

Après validation de cette maquette, procéder à la **Phase 1 — Gains rapides** (correction du sous-titre « Dépenses », suppression des doublons, pastille de notifications, menu profil, icônes distinctes, harmonisation du vocabulaire) sur les dashboards existants, puis intégrer progressivement le dashboard directeur.
