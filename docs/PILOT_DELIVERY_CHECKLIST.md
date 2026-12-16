# UNIVIA — Checklist de livraison pilote et onboarding manuel

**Issue de suivi :** #423
**Version :** 1.0 — 16 décembre 2026
**Périmètre :** établissement pilote unique, installation manuelle, répétable, sans improvisation.
**Statut :** checklist opérationnelle. **Aucune étape ci-dessous n'est attestée comme exécutée** tant que la colonne « Preuve » n'est pas remplie.

## Relations avec les documents existants

Cette checklist **ne duplique pas** les documents suivants ; elle les orchestre et ajoute les étapes propres à la livraison pilote :

| Document | Rôle dans cette livraison |
|---|---|
| [`docs/PILOT_SCOPE.md`](./PILOT_SCOPE.md) | Périmètre gardé / modules gelés. Aucune étape de cette checklist ne dépend d'un module gelé. |
| [`docs/ONBOARDING_ECOLE.md`](./ONBOARDING_ECOLE.md) | Runbook de préparation, autorisations et décisions contractuelles (Phases 0 à 7). |
| [`docs/PILOT_UAT_CHECKLIST.md`](./PILOT_UAT_CHECKLIST.md) | Portes techniques UAT et décisions Go / No-Go. |
| [`docs/SUPPORTS_FORMATION.md`](./SUPPORTS_FORMATION.md) | Supports de formation par rôle. |
| [`docs/PRODUCTION_BACKUP_RESTORE_ROLLBACK.md`](./PRODUCTION_BACKUP_RESTORE_ROLLBACK.md) | Sauvegarde, restauration et retour arrière. |
| [`docs/ONBOARDING_ECOLE.md`](./ONBOARDING_ECOLE.md) Phase 0 | Prérequis de préparation non négociables. |

**Règle permanente :** aucune mutation Supabase/Vercel Production (SQL, données, Auth, Storage, configuration) sans autorisation explicite du mainteneur, sauvegarde vérifiée, plan de retour et revue humaine (règle #130).

---

## Étape 0 — Prérequis non négociables

*Aucune étape ci-dessous ne commence avant que cette ligne soit complète.*

- [ ] Prérequis de [`docs/ONBOARDING_ECOLE.md`](./ONBOARDING_ECOLE.md) Phase 0 validés (cible Production confirmée, migrations réconciliées, CI verte, sauvegarde).
- [ ] CI verte sur le commit livré (`gh run list` ou badge CI) — preuve : ____________
- [ ] Décision Go / No-Go du pilote consignée dans #150 — preuve : ____________
- [ ] Autorisation explicite de l'opération de création d'établissement obtenue par écrit — preuve : ____________

**Aucune étape suivante n'est autorisée tant que ces cases ne sont pas cochées.**

---

## 1. Avant — Préparation sur site (hors application)

**Objectif :** arriver chez l'établissement avec tout le nécessaire, sans improviser.

### 1.1 Accord et contacts

- [ ] Identité juridique de l'établissement, représentant habilité et périmètre du service confirmés (voir `ONBOARDING_ECOLE.md` Phase 1).
- [ ] Responsables nommés côté établissement : **direction**, **personne au scanner**, **référent support**.
- [ ] Canal de support direct convenu (email / téléphone) et personne qui journalisera les incidents et demandes.

### 1.2 Données à collecter avant l'installation

- [ ] Liste des **classes** (nom, niveau/option/departement si universitaire).
- [ ] Liste des **cours** (nom, classe, salle, jour, heures).
- [ ] Liste des **élèves** (nom, prénom, classe — format CSV selon l'import, voir étape 2.2).
- [ ] **Photos** si utilisées : format, taille, consentement. *NB : le bucket `students` historique est public ; toute nouvelle photo passe par le bucket privé `student-photos` (#162). Aucune photo réelle n'est copiée dans un environnement de test.*
- [ ] Jeu de **rôles et comptes** à créer : un compte **direction**, un compte **scanner** (agent de pointage), rôles scolaires applicables.
- [ ] Matériel d'**impression des cartes QR** vérifié (imprimante, papier, encre) et test d'impression fait à blanc.

### 1.3 Contrôles de préparation

- [ ] Aucune donnée réelle d'élève n'a été saisie ailleurs que dans le tenant de l'établissement.
- [ ] Les comptes à créer sont **individuels** (jamais de mot de passe partagé ou transmis en clair).

**Preuve étape 1 :** ____________

---

## 2. Installation — Mise en service manuelle

**Objectif :** établissement créé, élèves importés, cartes imprimées, scanner installé, un scan réel effectué.

### 2.1 Création de l'établissement et des comptes

- [ ] Établissement créé via le **parcours applicatif validé** (jamais de SQL ad hoc).
- [ ] Compte **direction** invité, activé, membership unique vérifié.
- [ ] Compte **scanner** créé avec le rôle limité (si rôle disponible) ou compte direction de salle selon le périmètre actuel.
- [ ] Tests de refus exécutés : compte non rattaché, autre tenant, rôle sans capacité — preuve : ____________

### 2.2 Import / saisie des élèves

- [ ] Fichier d'import préparé, champs contrôlés, **validation de l'établissement** obtenue avant import.
- [ ] Import exécuté (saisie ou import CSV/XLSX selon le mécanisme livré) ; rapport d'erreurs conservé et lignes rapprochées.
- [ ] Effectif attendu = effectif importé : ____________ élèves.

### 2.3 Cartes QR

- [ ] Cartes étudiantes **générées** depuis les élèves réels.
- [ ] Cartes **imprimées** et vérifiées : matricule lisible, QR scannable, identité école.
- [ ] Aucun QR n'est réutilisé entre deux élèves ; le QR est opaque (jamais le matricule).

### 2.4 Application mobile scanner

- [ ] Application mobile (scanner) **installée** sur le appareil de l'établissement.
- [ ] Connexion du scanner testée avec le compte dédié.
- [ ] **Test de scan réel** effectué dans l'établissement : carte → scan → présence confirmée.
- [ ] Test **hors ligne** effectué : scan sans réseau → état EN ATTENTE → resynchronisation au retour du réseau → **aucun doublon** de présence.
- [ ] Test de refus effectué : carte d'un **autre établissement** refusée.

**Preuve étape 2 :** ____________

---

## 3. Formation express (3 profils, 15 minutes chacun)

*Supports détaillés : [`docs/SUPPORTS_FORMATION.md`](./SUPPORTS_FORMATION.md).*

### 3.1 Direction (vue du jour, absences)

- [ ] Vue du jour : planning, effectif, présences compris.
- [ ] Absences : liste, filtres, export CSV / impression compris.
- [ ] Comprend la distinction **présent / non pointé / absent** (jamais « absent » pour un cours futur).

### 3.2 Personne au scanner (scan, hors ligne, resynchronisation)

- [ ] Contexte de pointage : classe et cours choisis.
- [ ] Scan d'une carte → présence confirmée.
- [ ] File hors ligne comprise (EN ATTENTE puis confirmation).
- [ ] Resynchronisation comprise ; un doublon est confirmé, pas une erreur bloquante.

### 3.3 Carte perdue ou endommagée

- [ ] Procédure connue : saisie manuelle du code si carte HS ; **rotation du QR** si carte perdue (l'ancien token est révoqué).
- [ ] Personne formée sait qui déclenche la rotation (direction).

**Preuve étape 3 :** ____________

---

## 4. Après — Suivi post-installation

- [ ] **Point de suivi à J+7** planifié et tenu — date : ____________
- [ ] **Canal de support direct** opérationnel (testé) : ____________
- [ ] **Journal des incidents et des demandes** ouvert — emplacement : ____________
  *Ce journal alimente la décision de dégeler ou non les modules ; toute demande de l'établissement pilote y est consignée avant toute décision de dégel (règle `PILOT_SCOPE.md`).*
- [ ] Contrôle des accès et memberships refait après l'installation.

---

## 5. Sortie / retour arrière (si le pilote s'arrête)

- [ ] **Export des données** de l'établissement réalisé et vérifié.
- [ ] Décision consignée : **suppression** ou **archivage** (l'archivage est le comportement normal ; la suppression physique est irréversible et cascade sur les présences et règlements).
- [ ] Comptes révoqués / memberships suspendus.
- [ ] Matériel (cartes imprimées) restitué ou détruit si données nominatives.
- [ ] Rapport de fin de pilote rédigé (durée mesurée, incidents, demandes, recommandation de dégel ou non).

---

## Récapitulatif des preuves

| Étape | Preuve (run ID, lien, nom) | Date | Responsable |
|---|---|---|---|
| 0 — Prérequis | | | |
| 1 — Avant | | | |
| 2 — Installation | | | |
| 3 — Formation | | | |
| 4 — Après | | | |
| 5 — Sortie | | | |

## Parcours de démonstration en 5 minutes (issue #416)

Script à suivre pour une démonstration bout-en-bout. Aucune donnée réelle : utiliser uniquement l'établissement synthétique et ses fixtures.

1. **(0:00-0:30) Contexte** - Présenter l'établissement de démonstration (nom, classes, cours) et le tableau de bord direction (vue du jour, vide au départ).
2. **(0:30-1:30) Carte QR** - Générer et imprimer (ou exporter en PDF) une carte étudiante QR pour un élève fictif. Montrer le QR opaque, sans donnée personnelle.
3. **(1:30-3:00) Scan** - Scanner la carte avec l'application mobile (ou le scanner PWA) : présence confirmée, doublon refusé si rescanné, hors ligne puis resynchronisation sans doublon.
4. **(3:00-4:00) Présences / absences** - Retrouver la présence dans la saisie des présences et la vue des absences pour le cours concerné.
5. **(4:00-5:00) Vue direction** - Rafraîchir le tableau de bord direction : présence comptabilisée, isolation vérifiée (un compte d'un autre établissement ne voit rien).

Prérequis démo : établissement synthétique créé, classe et cours fictifs, élèves fictifs, cartes QR imprimées, application scanner installée, compte direction actif. Aucun module gelé (finance, admissions, plans SaaS) n'est utilisé.

## Critères d'acceptation de l'issue #423

- [ ] Checklist écrite, relue, et **testée à blanc** sur l'établissement de démonstration (données synthétiques).
- [ ] Durée cible d'installation mesurée (objectif : une demi-journée sur place).
- [ ] Aucune étape ne dépend d'un module gelé (finance, admissions, plans SaaS).
- [ ] Les demandes de l'établissement pilote sont consignées avant toute décision de dégel.

## Limites connues

- Cette checklist décrit l'**onboarding manuel** du pilote ; ce n'est pas un produit SaaS automatisé.
- Les étapes d'installation supposent que le socle pilote (QR, scanner, présences, dashboard direction, isolation) est disponible et déployé. L'état de déploiement réel est suivi dans `implementation-inventory.md` et #150.
- Aucune étape n'autorise une mutation Production sans les portes de l'étape 0.
