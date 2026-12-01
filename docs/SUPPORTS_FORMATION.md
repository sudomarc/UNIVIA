# UNIVIA — Supports de Formation et Démonstration par Rôle

**Issue** : #236 — Préparer les supports de formation et démonstration par rôle  
**Date** : 2026-12-01  
**Version** : 1.0

---

## Principe

Tous les supports s'appuient sur l'**école de démo** "Institut Horizon de Conakry" (`is_demo=true`, slug `institut-horizon`) pré-configurée avec :
- 8 classes (maternelle → université)
- 12 professeurs (taux horaires variés)
- 120 élèves (codes QR générés)
- 8 cours/jour (planning complet Lundi-Dimanche)
- Frais, paiements, dépenses fictifs
- Données accessibles à tous comptes pour formation sans risque

---

## 1. KIT FORMATION AGENT POINTAGE (PWA Scanner)

### Public Cible
Agents de pointage (salle de classe, portique entrée)

### Durée
**30 minutes** (15 min théorie + 15 min pratique)

### Support : Fiche Mémo 1 Page (Recto/Verso)

```
╔═══════════════════════════════════════════════════════════════════╗
║                    UNIVIA SCANNER — MEMO RAPIDE                    ║
╠═══════════════════════════════════════════════════════════════════╣
║ CONNEXION                                                          ║
║   URL: https://scan.univia.school                                  ║
║   Identifiants: fournis par l'admin de l'école                     ║
╠═══════════════════════════════════════════════════════════════════╣
║ FLUX QUOTIDIEN                                                     ║
║   1. Choisir CLASSE + COURS (actif maintenant)                    ║
║   2. Scanner QR carte élève (caméra ou saisie manuelle)           ║
║   3. Lire résultat:                                                ║
║      ✅ Vert = Confirmé    ⚠️ Orange = Doublon    ❌ Rouge = Erreur║
║   4. Continuer scan suivant                                        ║
╠═══════════════════════════════════════════════════════════════════╣
║ HORS LIGNE                                                         ║
║   • "EN ATTENTE" = pas encore confirmé par serveur                ║
║   • Synchro auto au retour réseau (ou réouverture app)            ║
║   • Doublon serveur = "Confirmé" (pas erreur)                     ║
╠═══════════════════════════════════════════════════════════════════╣
║ CODES D'ERREUR COURANTS                                            ║
║   • "pas_de_cours"   → Aucun cours actif pour cette classe        ║
║   • "cours_ambigu"   → Plusieurs cours actifs → choisir après scan║
║   • "qr_invalide"    → Élève inconnu / QR endommagé               ║
║   • "salle_invalide" → Salle ne correspond pas au cours           ║
║   • "session"        → Reconnexion requise                        ║
╠═══════════════════════════════════════════════════════════════════╣
║ RÈGLES D'OR                                                        ║
║   ☐ Jamais "Confirmé" sans validation serveur                     ║
║   ☐ Un scan = une présence (anti-doublon auto)                    ║
║   ☐ Carte QR ≠ preuve identité (serveur valide tout)              ║
║   ☐ Hors ligne = file persistée, jamais perdue                    ║
╚═══════════════════════════════════════════════════════════════════╝
```

### Exercice Pratique (15 min)
1. Connexion compte `demo-prof@horizon.test` / mot de passe fourni
2. Sélectionner classe "6ème A" + cours "Mathématiques" (actif)
3. Scanner 3 cartes QR élèves démo (fournies imprimées)
4. Vérifier : ✅ Confirmé pour chacun
5. Simuler hors ligne (mode avion) → 1 scan → "EN ATTENTE"
6. Rétablir réseau → Synchro auto → ✅ Confirmé

---

## 2. KIT FORMATION PROFESSEUR (Dashboard Web)

### Public Cible
Enseignants (saisie présence manuelle, consultation salaire)

### Durée
**45 minutes** (20 min théorie + 25 min pratique)

### Support : Guide Étape par Étape

#### Module A : Connexion & Navigation (5 min)
```
1. URL: https://[slug].univia.school/login
2. Email professeur + mot de passe
3. Redirection auto → /dashboard (onglet "Enseignants")
4. Sidebar: "Enseignants et salaires" + "Saisie des présences"
```

#### Module B : Saisie Présence Manuelle (15 min)
```
Scénario: Élève absent au scan, présent physiquement
1. Cliquer "Saisie des présences"
2. Filtrer: Date aujourd'hui + Son cours (auto-filtré)
3. Chercher élève dans liste
4. Cliquer statut → "Présent"
5. Justification: "Présent physiquement, carte oubliée" (min 3 chars)
6. Valider → Présence visible immédiatement en vert
```

#### Module C : Consultation Salaire (10 min)
```
1. Onglet "Enseignants et salaires"
2. Sa fiche: Taux horaire, affectations cours
3. Onglet "Salaire" → Mois courant
4. Détail: Heures validées × Taux = Montant GNF
5. Clôture mensuelle: bloquée après validation admin
```

#### Module D : Affectations Cours (5 min)
```
1. Onglet "Enseignants" → Ses cours
2. Voir: Jour, Heure, Classe, Salle
3. Conflits horaires: signalés automatiquement (rouge)
```

### Exercice Pratique (25 min)
- Scénario complet: Saisie 3 présences (Présent, Absent justifié, Retard)
- Vérification dashboard Directeur (absences mises à jour)
- Consultation salaire mois en cours

---

## 3. KIT FORMATION SCOLARITÉ (Registrar)

### Public Cible
Responsable scolarité / Secrétariat élèves

### Durée
**60 minutes** (25 min théorie + 35 min pratique)

### Modules

#### Module A: Gestion Élèves CRUD (20 min)
```
Créer élève unique:
1. "Gestion des élèves" → "Ajouter élève"
2. Nom, Prénom, Classe (dropdown), Date naissance
3. Valider → Code QR généré → Carte imprimable

Modifier/Archiver:
1. Recherche (Ctrl+K) → Cliquer élève → "Modifier" ou "Archiver"
2. Archiver = masqué listes actives, présences conservées
3. Suppression: saisie "SUPPRIMER DEFINITIVEMENT" (⚠️ cascade)
```

#### Module B: Import CSV Lot (10 min)
```
Préparation CSV (colonnes exactes):
nom,prenom,classe_id,date_naissance
Diallo,Mamadou,uuid-classe-6A,2014-03-15
Bah,Aissatou,uuid-classe-6A,2014-07-22

Import:
1. "Gestion des élèves" → "Importer"
2. Sélectionner fichier → Aperçu analyse
3. Lignes valides / Erreurs (ligne, champ, raison)
4. Confirmer → Atomique (tout ou rien)
```

#### Module C: Cartes QR (5 min)
```
1. "Cartes QR" → Filtrer classe
2. "Imprimer les cartes" → Préparation images
3. Ctrl+P → Planches 10 cartes/page (format officiel)
4. Découpage → Distribution élèves
```

#### Module D: Exports Absences (5 min)
```
1. "Absences" → Filtrer Date/Classe/Cours
2. Export CSV: absences-YYYY-MM-DD.csv
3. Impression: Ctrl+P (mise en page officielle)
```

### Exercice Pratique (35 min)
- Créer 3 élèves uniques
- Importer lot 10 élèves (CSV fourni)
- Archiver 1 élève test
- Générer cartes QR classe 6ème A
- Exporter absences hier → vérifier fichier CSV

---

## 4. KIT FORMATION COMPTABLE (Accountant)

### Public Cible
Comptable / Gestionnaire finances

### Durée
**60 minutes** (20 min théorie + 40 min pratique)

### Modules

#### Module A: Frais Scolarité (15 min)
```
Créer frais:
1. "Scolarité" → "Nouveau frais"
2. Libellé: "Inscription 2026-2027"
3. Classe: 6ème A, Année: 2026-2027
4. Montant: 500000 GNF, Échéance: 2026-10-15
5. Valider → Attaché à classe/année

Voir: Liste frais par classe, statuts auto (Réglé/Partiel/Impayé)
```

#### Module B: Saisie Paiements (15 min)
```
1. "Scolarité" → Élève → "Nouveau règlement"
2. Frais: "Inscription 2026-2027" (filtre auto classe/année)
3. Montant: 200000, Date: aujourd'hui, Note: "Espèces"
4. Valider → Solde mis à jour (Attendu 500k / Réglé 200k / Solde 300k)
5. Doublon: même élève+frais+montant+date = signalé non bloquant
```

#### Module C: Dépenses & Grand Livre (15 min)
```
Dépense:
1. "Comptabilité" → "Nouvelle dépense"
2. Catégorie: "Salaires" / "Matériel" / "Loyer" / etc.
3. Montant, Date, Note → Valider

Grand Livre:
1. "Comptabilité" → Filtrer période (mois/trimestre)
2. Recettes (paiements) + Dépenses + Solde
3. Par catégorie: trié décroissant
4. Export CSV + Impression
```

#### Module D: Exports & Rapports (10 min)
```
Scolarité Export: Filtres classe/statut/année → CSV
Comptabilité Export: Filtres période → CSV Grand Livre
Impression: Ctrl+P sur chaque vue (mise en page officielle)
```

### Exercice Pratique (40 min)
- Créer 2 frais (Inscription + Mensualité)
- Saisir 5 paiements partiels/complets
- Saisir 3 dépenses catégories différentes
- Vérifier grand livre + exports CSV
- Imprimer rapport mensuel

---

## 5. KIT FORMATION DIRECTEUR (Pilotage)

### Public Cible
Directeur d'établissement

### Durée
**45 minutes** (15 min théorie + 30 min pratique)

### Modules

#### Module A: Dashboard Quotidien (10 min)
```
Vue Générale: Planning jour + KPIs (Effectif, Présents, Absents, Alertes)
Filtres: Date, Classe, Cours
Cours disponibles: Tous cours du jour malgré filtre cours
```

#### Module B: Vues Décisionnelles (15 min)
```
Absences: Liste imprimable cours terminés sans scan
Scolarité: Taux recouvrement par classe (Attendu/Réglé/Solde/%)
Comptabilité: Trésorerie (Recettes/Dépenses/Solde) + par catégorie
Exports: Tous CSV + Impression papier officiel
```

#### Module C: Gestion Équipe (5 min)
```
"Team" → Inviter Admin/Registrar/Comptable/Prof
Suspendre/Réactiver membre
Lier compte Auth existant (si déjà inscrit ailleurs)
```

### Exercice Pratique (30 min)
- Analyse dashboard jour J (absences, conflits, finances)
- Export absences + Scolarité + Comptabilité
- Inviter 1 admin test → vérifier accès
- Simuler décision: clôture paie professeurs

---

## 6. KIT DÉMONSTRATION CLIENT (Pré-vente)

### Public Cible
Décideurs établissements prospects

### Durée
**20 minutes** (Démo guidée)

### Scénario Démonstration (Script)

#### 1. Introduction (2 min)
> "UNIVIA — Gestion scolaire unifiée. Pointage QR temps réel, finances intégrées, multi-écoles natif."

#### 2. Pointage Temps Réel (5 min)
- Ouvrir PWA Scanner (mobile)
- Scanner 2 cartes QR élèves démo
- Montrer: Confirmation instantanée + horodatage Conakry
- Simuler doublon → "Déjà pointé"
- **Message clé** : "Zéro papier, zéro saisie manuelle, fiable hors ligne"

#### 3. Dashboard Directeur (5 min)
- Ouvrir Dashboard Institut Horizon
- Vue Générale : Planning + KPIs
- Absences : Export CSV en 1 clic
- Scolarité : Taux recouvrement par classe
- Comptabilité : Grand livre temps réel
- **Message clé** : "Pilotage complet, exports officiels, isolation totale"

#### 4. Isolation Multi-Écoles (3 min)
- Changer école dans sélecteur (si multi-compte)
- Montrer : Données完全隔离
- **Message clé** : "Chaque établissement = silo étanche. RGPD by design."

#### 5. Questions / Clôture (5 min)
- Remettre fiche technique 1 page
- Planifier atelier formation si intérêt

### Fiche Technique Démo (1 page recto)

```
╔═══════════════════════════════════════════════════════════════════╗
║                      UNIVIA — FICHE TECHNIQUE                      ║
╠═══════════════════════════════════════════════════════════════════╣
║ ARCHITECTURE                                                       ║
║   • Next.js 16 (Web) + React Native/Expo (Mobile) + PWA Scanner   ║
║   • Supabase PostgreSQL 17 (Production unique, eu-north-1)        ║
║   • RLS natif + isolation tenant par school_id                    ║
╠═══════════════════════════════════════════════════════════════════╣
║ MODULES CLÉS                                                       ║
║   ✅ Pointage QR (PWA + Mobile) — Hors ligne, anti-doublon        ║
║   ✅ Dashboard Directeur — Pilotage temps réel + exports          ║
║   ✅ Scolarité — Frais, paiements, soldes, statuts auto           ║
║   ✅ Comptabilité — Grand livre, dépenses, catégories             ║
║   ✅ Académique LMD — UE/EC, inscriptions, notes, délibérations   ║
║   ✅ Admissions — Candidatures, documents, notifications          ║
║   ✅ Multi-écoles natif — 1 compte = 1 école, isolation stricte   ║
╠═══════════════════════════════════════════════════════════════════╣
║ SÉCURITÉ & CONFORMITÉ                                              ║
║   🔒 RLS PostgreSQL + policies par rôle                          ║
║   🔒 Single identity (1 compte = 1 école)                        ║
║   🔒 Photos élèves : bucket privé + URLs signées (TTL 1h)         ║
║   🔒 Consentement tuteur requis (RGPD)                           ║
║   🔒 Audit trail complet (column-level)                          ║
║   🔒 Production-only — Pas de staging, pas de données test en Prod║
╠═══════════════════════════════════════════════════════════════════╣
║ DÉPLOIEMENT                                                        ║
║   • Vercel (Web) + EAS (Mobile) — CI/CD automatisée              ║
║   • Migrations SQL incrémentales + revue humaine obligatoire      ║
║   • Backup Supabase avant toute migration Production              ║
║   • Formation incluse (école de démo persistante)                 ║
╚═══════════════════════════════════════════════════════════════════╝
```

---

## 7. MATRICE RÉCAPITULATIVE DES SUPPORTS

| Support | Format | Cible | Durée | Fichier |
|---------|--------|-------|-------|---------|
| Memo Agent Pointage | 1 page A5 recto/verso | Agents | 30 min | `docs/FORMEME_POINTAGE.md` |
| Guide Professeur | 4 pages A4 | Professeurs | 45 min | `docs/FORMGUIDE_PROF.md` |
| Guide Scolarité | 6 pages A4 | Registrar | 60 min | `docs/FORMGUIDE_SCOLARITE.md` |
| Guide Comptable | 5 pages A4 | Comptable | 60 min | `docs/FORMGUIDE_COMPTABLE.md` |
| Guide Directeur | 4 pages A4 | Directeur | 45 min | `docs/FORMGUIDE_DIRECTEUR.md` |
| Démo Client | Script + 1 page | Prospects | 20 min | `docs/DEMO_CLIENT.md` |

---

## 8. MAINTENANCE DES SUPPORTS

- **Règle** : Toute modification UI → Mise à jour supports correspondants dans même PR
- **Révision** : Trimestrielle ou à chaque release majeure
- **Versioning** : Dans header de chaque doc (Date, Version, Auteur)
- **Stockage** : Dossier `docs/formation/` (à créer) + liens dans README

---

## 9. CHECKLIST LIVRAISON FORMATION (Pour Équipe Support)

```
Établissement: ________________________  Date: ___________

☐ Comptes créés (Directeur + Équipe)
☐ Accès école de démo validé (Institut Horizon)
☐ Fiche memo agent pointage remise (imprimée)
☐ Guide professeur remis (PDF + démo)
☐ Guide scolarité remis + exercice import CSV fait
☐ Guide comptable remis + exercice paiements fait
☐ Guide directeur remis + dashboard exploré
☐ Démonstration client effectuée (si pré-vente)
☐ Canal support dédié créé (Slack/Email)
☐ Rendez-vous rétrospective J+7 planifié

Formateur: ________________________  Signature: ___________
```

---

**Note** : Ces supports sont vivants. Les exercices pratiques utilisent l'école de démo `institut-horizon` qui ne doit jamais être modifiée en données réelles.