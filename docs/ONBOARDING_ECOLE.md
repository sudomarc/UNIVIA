# UNIVIA — Parcours d'Onboarding Opérationnel Nouvel Établissement

**Issue** : #234 — Écrire le parcours d'onboarding opérationnel d'un nouvel établissement  
**Date** : 2026-12-01  
**Version** : 1.0

---

## Principe Fondamental

UNIVIA est **Production-only**. Aucun environnement staging/test n'est créé. L'onboarding se fait directement sur le projet Supabase Production `univia` avec les garde-fous suivants :
- Backup vérifié avant toute opération
- Autorisation explicite du mainteneur
- Données de démo isolées (`is_demo=true`) pour formation sans risque

---

## Phase 0 : Prérequis Avant Onboarding (Responsabilité Plateforme)

| Étape | Description | Validé par |
|-------|-------------|------------|
| 0.1 | Projet Supabase Production `univia` opérationnel (PostgreSQL 17, région eu-north-1) | DevOps |
| 0.2 | Migrations de base appliquées (schéma v2 + finances + multi-écoles + LMD + admissions) | DevOps + Mainteneur |
| 0.3 | Bucket `student-photos` privé + bucket `school-documents` + bucket `admission-documents` créés | DevOps |
| 0.4 | Données de démo accessibles (`is_demo=true`) : école "Institut Horizon", 8 classes, 12 profs, 120 élèves | DevOps |
| 0.5 | CI verte : typecheck, lint, build, 205 tests passent | CI |
| 0.6 | DPO nommé, coordonnées publiques, DPA fournisseurs signés | Mainteneur |
| 0.7 | Procédure breach documentée et exercice table-top effectué | DPO |

---

## Phase 1 : Création de l'Établissement (Super Admin)

### 1.1 Création via Console Super Admin

**Interface** : `/platform/schools` (accessible uniquement rôle `dev`)

**Champs requis** :
| Champ | Format | Exemple | Notes |
|-------|--------|---------|-------|
| Nom | Texte 2-160 chars | "Université Alpha de Conakry" | Nom officiel |
| Slug | `^[a-z0-9]+(?:-[a-z0-9]+)*$` | "universite-alpha-conakry" | Unique, URL-friendly |
| Statut | `active` / `suspended` | `active` | Par défaut `active` |
| `is_demo` | Boolean | `false` | `true` uniquement pour école de formation |

**Action SQL équivalente** (si via migration) :
```sql
insert into public.schools (id, name, slug, status, is_demo)
values (gen_random_uuid(), 'Université Alpha de Conakry', 'universite-alpha-conakry', 'active', false);
```

### 1.2 Vérification Post-Création

- [ ] École visible dans `/platform/schools`
- [ ] `school_id` généré (UUID v4)
- [ ] Aucune erreur RLS (Super Admin voit toutes les écoles via `is_platform_admin()` désactivé mais contournement via `service_role`)

---

## Phase 2 : Création du Compte Directeur (Premier Utilisateur)

### 2.1 Invitation Directeur

**Méthode** : Endpoint `/api/schools/[slug]/members` (POST) ou Console Super Admin

**Payload** :
```json
{
  "email": "directeur@universite-alpha.edu.gn",
  "role": "director",
  "full_name": "Dr. Alpha Bah"
}
```

**Processus** :
1. Super Admin crée l'invitation via API
2. Email envoyé avec lien d'invitation (si service email configuré) ou lien manuel
3. Directeur clique lien → redirection `/auth/complete` → création mot de passe
4. Compte Auth créé + `school_membership` lié à l'école avec rôle `director`

### 2.2 Vérification Accès Directeur

- [ ] Directeur peut se connecter sur `/login`
- [ ] Redirection automatique vers `/[slug]/dashboard` (son école)
- [ ] Dashboard affiche "Vue générale" avec planning du jour
- [ ] Accès à toutes sections : Suivi quotidien, Vie scolaire, Finances, Administration

---

## Phase 3 : Configuration Initiale par le Directeur

### 3.1 Ajout de l'Équipe (Admins, Registrar, Comptable)

**Interface** : `/[slug]/team` (section "Gestion d'équipe")

**Rôles disponibles** :
| Rôle | Capacités | Qui l'assigne |
|------|-----------|---------------|
| `admin` | Tout académique + finances + équipe | Directeur |
| `registrar` | Académique (élèves, cours, inscriptions) | Directeur/Admin |
| `accountant` | Finances (frais, paiements, dépenses) | Directeur/Admin |
| `teacher` | Pointage, précense, salaires | Directeur/Admin |

**Processus** : Même que Phase 2.1 — invitation par email.

### 3.2 Création des Données Académiques de Base

**Ordre recommandé** :
1. **Classes** (`/[slug]/classes`) — Niveaux, options, départements
2. **Cours** (`/[slug]/courses`) — Avec horaires, enseignants, salles
3. **Élèves** (`/[slug]/students`) — Import CSV possible (500 max/batch)
4. **Enseignants** (`/[slug]/teachers`) — Avec taux horaire

### 3.3 Configuration Financière

**Frais par classe** (`/[slug]/school-life/fees`) :
- Libellé, montant GNF, échéance, année scolaire

**Dépenses** (`/[slug]/accounting`) :
- Catégories prédéfinies : `loyer`, `salaires`, `materiel`, `fournitures`, `transport`, `communication`, `maintenance`, `autre`

---

## Phase 4 : Formation et Tests (Avec Données Démo)

### 4.1 Accès aux Données Démo

L'école de démo "Institut Horizon de Conakry" (`is_demo=true`, slug `institut-horizon`) est accessible à tous les comptes pour formation.

**Comptes de test** (pré-créés dans migration) :
| Rôle | Email | Contexte |
|------|-------|----------|
| Directeur | `demo-directeur@horizon.test` | École Horizon |
| Admin | `demo-admin@horizon.test` | École Horizon |
| Comptable | `demo-comptable@horizon.test` | École Horizon |
| Scolarité | `demo-scolarite@horizon.test` | École Horizon |
| Professeur | `demo-prof@horizon.test` | École Horizon |

### 4.2 Scénarios de Formation Recommandés

| Scénario | Persona | Actions |
|----------|---------|---------|
| **Pointage quotidien** | Agent de pointage | Scanner QR élève → confirmer présence → vérifier doublon |
| **Saisie présence manuelle** | Professeur | `/presences` → sélection élève/cours → statut `present`/`absent`/`retard` |
| **Gestion élèves** | Scolarité | Ajouter/modifier/archiver élève → import CSV |
| **Frais scolarité** | Comptable | Créer frais → saisir paiement → export CSV |
| **Dépenses** | Comptable | Ajouter dépense → grand livre → export |
| **Dashboard Directeur** | Directeur | Vue générale → absences → classes → exports |

### 4.3 Checklist Validation Formation

- [ ] Agent de pointage maîtrise scan + hors ligne + synchro
- [ ] Professeur sait saisir présence manuelle
- [ ] Scolarité gère élèves (CRUD + import)
- [ ] Comptable gère frais/paiements + dépenses + exports
- [ ] Directeur lit dashboard + exports
- [ ] Tous comprennent isolation tenant (ne voient PAS les autres écoles)

---

## Phase 5 : Mise en Production Réelle

### 5.1 Basculement Données Démo → Données Réelles

**Option A : Nettoyage + Reprise**
1. Archivage élèves/profs/cours de démo (via interface ou SQL)
2. Création données réelles

**Option B : Nouvelle École Propre (Recommandé)**
1. Laisser école de démo intacte pour future formation
2. Créer nouvelle école pour l'établissement réel (Phase 1-3)

### 5.2 Configuration Spécifique Établissement

| Configuration | Où | Défaut | Personnalisation |
|---------------|-----|--------|------------------|
| Fuseau horaire | Settings école | `Africa/Conakry` | Modifier si hors Guinée |
| Devise | Settings école | `GNF` (entiers) | Modifier si besoin |
| Langue UI | Settings école | `fr` | `fr` uniquement supporté v1 |
| Formats date/heure | Settings école | `DD/MM/YYYY`, `HH:mm` | Locale Guinée |

### 5.3 Consentement Photos/Données (RGPD)

**Obligatoire avant photos élèves** :
1. Collecte consentement tuteur légal (papier + scan dans `school-documents`)
2. Enregistrement dans `students.consent_photo_at` + `legal_guardian_consent`
3. Photo uploadée via bucket privé `student-photos` (URL signée)

---

## Phase 6 : Suivi Post-Lancement (Semaines 1-4)

### 6.1 Métriques à Surveiller

| Métrique | Cible | Fréquence |
|----------|-------|-----------|
| Scans/jour/élève | > 90% taux présence | Quotidien |
| Taux erreur scan | < 2% | Quotidien |
| Paiements saisis/semaine | 100% attendus | Hebdo |
| Temps réponse API | < 500ms p95 | Continue |
| Adoption profs (connexion/semaine) | > 80% | Hebdo |

### 6.2 Support Dédié Première Semaine

- Canal Slack/Email dédié
- Réponse < 4h heures ouvrées
- Escalade DevOps si incident Production

### 6.3 Rétrospective Post-Pilote (Semaine 4)

**Livrable** : Rapport avec :
- Métriques adoption
- Bugs/UX signalés
- Demandes fonctionnalités
- Décision : continuer / étendre / arrêter

---

## Références Techniques

| Document | Lien |
|----------|------|
| PRODUCTION_DEPLOYMENT_PLAN.md | Plan déploiement complet |
| PRODUCTION_BACKUP_RESTORE_ROLLBACK.md | Backup/rollback |
| MIGRATION_RECONCILIATION_PLAN.md | Migrations |
| PRIVACY_COMPLIANCE.md | RGPD, consentement |
| GLOSSAIRE_METIER.md | Vocabulaire |
| ADMIN_ROLES.md | Matrice rôles |

---

## Checklist Rapide Onboarding (Pour Super Admin)

```
☐ Phase 0 : Prérequis validés (backup, migrations, DPO, CI)
☐ Phase 1 : École créée dans Super Admin (nom, slug, active, non-demo)
☐ Phase 2 : Directeur invité + compte créé +首次 connexion OK
☐ Phase 3 : Équipe créée + données académiques de base + finances
☐ Phase 4 : Formation sur école de démo + validation scénarios
☐ Phase 5 : Basculement données réelles + config spécifique + RGPD
☐ Phase 6 : Monitoring semaine 1 + rétrospective semaine 4
```

---

**Approbation** : Ce document doit être validé par le Mainteneur avant premier onboarding réel.