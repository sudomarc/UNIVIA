# UNIVIA — Documentation Utilisateur par Rôle et Guides de Tâches

**Issue** : #235 — Rédiger la documentation utilisateur par rôle et les guides de tâches  
**Date** : 2026-12-01  
**Version** : 1.0

---

## Vue d'Ensemble des Rôles

| Rôle | Portail | Capacités Principales | Sections Dashboard |
|------|---------|----------------------|-------------------|
| **Directeur** | École | Pilotage complet, tout accès | Toutes (27 vues) |
| **Admin** | École | Gestion équipe + académique + finances | Toutes (27 vues) |
| **Registrar (Scolarité)** | École | Élèves, inscriptions, presence | Suivi quotidien, Vie scolaire |
| **Comptable** | École | Frais, paiements, dépenses, exports | Finances |
| **Enseignant** | École | Pointage, présence, salaire | Enseignants, Présences |
| **Agent Pointage (PWA)** | PWA Mobile | Scan QR uniquement | — |
| **Super Admin (DEV)** | Plateforme | Gestion écoles, comptes, audit | Super Admin Console |

---

## 🎓 GUIDE DIRECTEUR

### Accès
- URL : `https://<slug>.univia.school` → `/dashboard`
- Redirection automatique après login

### Vues Quotidiennes (Pilotes)

#### 1. Vue Générale (`/dashboard?vue=general`)
**Objectif** : Vue d'ensemble du jour
- Planning réel (cours actifs/à venir/terminés)
- Effectif total, présents, absents
- Alertes conflits horaires
- **Filtres** : Date, Classe, Cours

#### 2. Absences (`/dashboard?vue=absences`)
**Objectif** : Liste imprimable des absences
- Élèves × cours terminés sans scan
- **Export CSV** : Bouton "Exporter" (filtres date/classe/cours)
- **Impression** : `Ctrl+P` (mise en page dédiée)
- ⚠️ Ne montre que cours **terminés** ou **journée passée**

#### 3. Classes (`/dashboard?vue=classes`)
**Objectif** : Synthèse par classe
- Effectif, taux présence, absences par classe
- **Filtres** : Date, Classe

#### 4. Cours (`/dashboard?vue=cours`)
**Objectif** : Détail par cours
- Pour chaque cours : horaire, salle, professeur, effectif, présents/absents
- **Filtres** : Date, Classe, Cours

#### 5. Élèves (`/dashboard?vue=eleves`)
**Objectif** : Historique présence par élève
- Timeline scans (horodatage Conakry)
- Statut par cours : Présent / Non pointé / Absent
- **Filtres** : Date, Classe, Cours, Élève

#### 6. Cartes QR (`/dashboard?vue=cartes`)
**Objectif** : Génération/impression cartes élèves
- Filtre par classe
- Une carte par élève : nom, code QR, classe, école
- **Impression** : `Ctrl+P` (planches optimisées)

### Vues Finances (Si module activé)

#### 7. Scolarité (`/dashboard?vue=scolarite`)
- Frais par élève : attendu / réglé / solde / statut
- Filtres : Classe, Statut (réglé/partiel/impayé/sans frais), Année
- **Export CSV** + **Impression**

#### 8. Comptabilité (`/dashboard?vue=comptabilite`)
- Grand livre : recettes (paiements) + dépenses
- Solde + dépenses par catégorie
- Filtres : Période (date début/fin)
- **Export CSV** + **Impression**

### Vues Administration

#### 9. Gestion Élèves (`/dashboard?vue=gestion-eleves`)
- CRUD élèves : ajouter, modifier, archiver, supprimer (confirmation textuelle)
- Import CSV/XLSX (max 500 lignes, analyse navigateur)

#### 10. Gestion Cours (`/dashboard?vue=gestion-cours`)
- CRUD cours : planning hebdomadaire, conflits horaires détectés
- Association prof/classe/salle

#### 11. Enseignants et Salaires (`/dashboard?vue=enseignants`)
- Fiches professeurs : taux horaire, affectations cours
- Activités validées → calcul salaire mensuel
- Clôture paie (instantané immuable)

#### 12. Saisie Présences (`/dashboard?vue=presences`)
- Saisie manuelle présence/absence/retard
- Justification obligatoire pour corrections

---

## 📋 GUIDE ADMINISTRATEUR (Admin)

### Différences avec Directeur
- **Mêmes capacités** sauf : pas d'accès Super Admin Console
- Peut gérer équipe (inviter/suspendre membres)
- Accès complet académique + finances

### Tâches Spécifiques Admin

#### Gestion Équipe (`/dashboard?vue=team` ou `/[slug]/team`)
1. **Inviter membre** : Email + rôle → lien invitation
2. **Suspendre/Réactiver** : Toggle statut dans liste
3. **Changer rôle** : Director/Admin/Registrar/Accountant/Teacher
4. **Lier compte Auth existant** : Endpoint `/api/schools/[slug]/members/link`

#### Résolution Conflits
- Vérifier doublons élèves (QR, nom)
- Valider corrections présence (avec justification)

---

## 📚 GUIDE REGISTRAR / SCOLARITÉ (Responsable Scolarité)

### Capacités : `school_read`, `academic_write`

### Vues Accessibles
| Vue | Description |
|-----|-------------|
| `general`, `absences`, `classes`, `cours`, `eleves`, `cartes` | Suivi quotidien |
| `gestion-eleves`, `gestion-cours`, `presences` | Vie scolaire |
| `enseignants` | Lecture seule (affectations) |

### Guides de Tâches

#### Tâche 1 : Nouvel Élève (Inscription Administrative)
1. Aller à **Gestion Élèves** → "Ajouter élève"
2. Remplir : Nom, Prénom, Classe, Date naissance (optionnel)
3. Code QR généré automatiquement (unique par école)
3. **Optional** : Photo → upload (bucket privé, URL signée)
4. Valider → Élève visible dans liste + carte QR générée

#### Tâche 2 : Import Lot Élèves (CSV)
1. Préparer CSV : `nom,prenom,classe_id,date_naissance` (headers exacts)
2. **Gestion Élèves** → "Importer" → Sélectionner fichier
3. Aperçu analyse : lignes valides / erreurs détaillées
4. Confirmer → Import atomique (tout ou rien)

#### Tâche 3 : Archiver Élève (Fin d'année / Départ)
1. Sélectionner élève → "Archiver"
2. Confirmer : présences conservées, élève masqué listes actives
3. **Suppression physique** : Nécessite saisie `SUPPRIMER DEFINITIVEMENT` (⚠️ cascade présences)

#### Tâche 4 : Gestion Cours (Planning)
1. **Gestion Cours** → "Ajouter cours"
2. Remplir : Nom, Classe, Jour, Heure début/fin, Salle, Professeur
3. **Conflits détectés automatiquement** : même prof/classe/salle au même créneau
4. Valider → Cours visible dans planning + scanner

#### Tâche 5 : Saisie Présence Manuelle
1. **Saisie Présences** → Sélectionner Élève + Cours + Date
2. Statut : `Présent` / `Absent` / `Retard`
3. **Justification obligatoire** (min 3 chars) pour Absent/Retard
4. Valider → Présence visible immédiatement

#### Tâche 6 : Export Absences (Impression)
1. **Absences** → Filtrer Date/Classe/Cours
2. "Exporter CSV" → Fichier `absences-YYYY-MM-DD.csv`
3. Ou `Ctrl+P` → Impression mise en page officielle

---

## 💰 GUIDE COMPTABLE (Accountant)

### Capacités : `finance_read`, `finance_write`

### Vues Accessibles
| Vue | Description |
|-----|-------------|
| `scolarite`, `comptabilite` | Finances uniquement |

### Guides de Tâches

#### Tâche 1 : Créer Frais Scolarité
1. **Scolarité** → "Nouveau frais"
2. Remplir : Libellé, Classe, Année scolaire (AAAA-AAAA), Montant GNF (>0), Échéance
3. Valider → Frais attaché à la classe pour l'année

#### Tâche 2 : Saisir Paiement (Règlement)
1. **Scolarité** → Élève → "Nouveau règlement"
2. Choisir : Frais concerné (liste frais de sa classe/année)
3. Montant GNF, Date réception, Note optionnelle
4. **Doublon détecté** : Même élève + même frais + même montant + même jour → signalé non bloquant
5. Valider → Solde mis à jour

#### Tâche 3 : Saisir Dépense
1. **Comptabilité** → "Nouvelle dépense"
2. Libellé, Catégorie (liste prédéfinie), Montant GNF, Date, Note
3. Valider → Apparait dans Grand Livre

#### Tâche 4 : Exports Financiers
- **Scolarité** → Export CSV (filtres classe/statut/année)
- **Comptabilité** → Export Grand Livre CSV (filtres période)
- **Impression** : `Ctrl+P` sur chaque vue

#### Tâche 5 : Suivi Soldes
- **Scolarité** : Statuts auto-calculés (Réglé / Partiel / Impayé / Sans frais)
- **Comptabilité** : Solde = Recettes - Dépenses (par période)

---

## 👨‍🏫 GUIDE ENSEIGNANT (Teacher)

### Capacités : `teacher_workspace`

### Vues Accessibles
| Vue | Description |
|-----|-------------|
| `enseignants`, `presences` | Espace enseignant |

### Guides de Tâches

#### Tâche 1 : Pointage Élèves (Scanner PWA)
1. Ouvrir PWA : `https://scan.univia.school` (ou app mobile)
2. Connexion : Email admin salle + mot de passe
3. Sélectionner contexte : **Classe + Cours du moment** (cours actifs temps réel)
4. Scanner QR carte élève
5. Résultat immédiat : ✅ Confirmé / ⚠️ Doublon / ❌ Erreur
6. **Hors ligne** : "EN ATTENTE" → Synchro auto au retour réseau

#### Tâche 2 : Saisie Présence Manuelle (Si pas de scanner)
1. Dashboard Web → **Saisie Présences**
2. Sélectionner son cours (filtré auto par prof connecté)
3. Cliquer élève → Statut + Justification
4. Valider

#### Tâche 3 : Consulter Ses Affectations
1. **Enseignants** → Sa fiche
2. Voir : Cours attribués, Classes, Taux horaire
3. **Activités** → Heures réelles enseignées + validation admin

#### Tâche 4 : Suivi Salaire
1. **Enseignants** → "Salaire" (onglet)
2. Mois sélectionné → Détail : Heures validées × Taux horaire
3. Clôture mensuelle par admin → Instantané immuable

---

## 📱 GUIDE AGENT POINTAGE (PWA Scanner Mobile)

### Accès
- URL : `https://scan.univia.school` (PWA installable)
- **Pas d'app élève** — Carte physique uniquement

### Flux Quotidien

#### 1. Connexion
- Email admin salle + Mot de passe
- Session cookie httpOnly same-origin

#### 2. Choix Contexte (Obligatoire)
- Liste **Classes** + **Cours actifs maintenant** (Conakry)
- Optionnel : Salle
- Un seul cours actif proposé → auto-sélectionné
- Si ambiguous → choix après scan

#### 3. Scan QR
- Caméra (BarcodeDetector natif → 0 KB) ou saisie manuelle code
- Retour serveur : ✅ Enregistré / ⚠️ Doublon / ❌ Erreur
- Affichage : Nom élève + Cours + Heure locale Conakry

#### 4. Hors Ligne
- Pointages stockés IndexedDB (`vc-queue-v1`)
- État **"EN ATTENTE"** (jamais "Confirmé")
- Synchro auto : retour réseau + ouverture app
- Doublon serveur = "Confirmé" (pas erreur)

#### 5. Réglages
- Son (WebAudio généré)
- Vibration
- Pas de mode démo forcé / reset en Production

---

## 🛠️ GUIDE SUPER ADMIN (DEV - Plateforme)

### Accès
- Rôle `dev` dans `app_metadata` + `app_user_roles`
- URL : `/platform/*` (console plateforme)

### Vues Plateforme
| Page | Description |
|------|-------------|
| `/platform/schools` | Liste écoles + actions (créer, suspendre, voir) |
| `/platform/accounts` | Comptes plateforme + rôles |
| `/platform/activity` | Journal audit global (DEV uniquement) |
| `/platform/establishments` | Alias schools |

### Actions Critiques (Nécessitent `requirePlatformDev`)

#### Gestion Écoles
- Créer école : nom, slug, statut, is_demo
- Suspendre/Réactiver école
- Voir toutes écoles (même suspendues)

#### Gestion Comptes Plateforme
- Créer compte DEV
- Reset mot de passe
- Audit logs complets (TOUS les changements)

#### Monitoring
- Santé DB : `supabase db dump`, migration list
- Logs API : Dashboard Vercel/Supabase

---

## 🔐 RÈGLES TRANSVERSES (Tous Rôles)

### Sécurité
- **Jamais** de mot de passe par email/Slack
- Déconnexion : `/api/auth/logout` (invalide session)
- Changement mot de passe : `/api/auth/password` (12-72 chars UTF-8)
- Session : Cookie httpOnly same-origin, refresh token rotation

### Isolation Tenant (CRITIQUE)
- **Un utilisateur = Une seule école** (sauf DEV)
- Impossible d'accéder données autre école (403 `acces_etablissement_refuse`)
- Scanner PWA / Mobile : redirigé vers son école automatiquement
- QR code : validé côté serveur (école + cours actif + anti-doublon)

### Données Élèves (Protection Mineurs)
- **Minimisation** : Nom, Prénom, Classe, Code QR, Date naissance (optionnel)
- Photos : Bucket privé, URLs signées (TTL 1h), pas d'URL publique
- Consentement tuteur : Requis avant upload photo
- Export RGPD : Endpoint `/export/gdpr` (à implémenter)

### Formats Standards
| Donnée | Format | Exemple |
|--------|--------|---------|
| Date | `YYYY-MM-DD` (ISO) | `2026-12-01` |
| Heure | `HH:mm` (24h, Conakry) | `14:30` |
| Montant | Entier GNF | `500000` |
| QR Code | Alphanumérique max 64 | `ELEVE-12345-ABC` |
| Année scolaire | `AAAA-AAAA` | `2026-2027` |

---

## RÉFÉRENCE RAPIDE : RACCOURCIS CLAVIER

| Action | Raccourci |
|--------|-----------|
| Navigation sidebar | `Alt+1` à `Alt+9` (vues) |
| Filtre date | `Alt+D` |
| Filtre classe | `Alt+C` |
| Filtre cours | `Alt+U` |
| Export CSV | `Alt+E` |
| Impression | `Ctrl+P` |
| Nouveau (élève/cours/frais) | `Alt+N` |
| Recherche élève | `Ctrl+K` |

---

## LIENS UTILES

| Ressource | URL |
|-----------|-----|
| Dashboard École | `https://<slug>.univia.school/dashboard` |
| Scanner PWA | `https://scan.univia.school` |
| Super Admin | `https://univia.school/platform/schools` |
| API Docs | `docs/INVENTORY_API_ROUTES.md` |
| Glossaire | `docs/GLOSSAIRE_METIER.md` |
| Architecture | `docs/produit-architecture.md` |

---

**Note** : Cette documentation évolue avec le produit. Toute modification d'interface nécessite mise à jour correspondante.