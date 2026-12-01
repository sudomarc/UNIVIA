# UNIVIA — Obligations Confidentialité, Consentement, Conservation (Issue #227)

**Date** : 2026-11-30  
**Version** : 1.0  
**Cadre** : RGPD (UE) + Loi guinéenne sur la protection des données + Bonnes pratiques SaaS éducation

---

## 1. Principes Fondamentaux

### 1.1 Minimisation des Données
> **Principe** : Ne collecter que ce qui est strictement nécessaire à la finalité déclarée.

| Donnée | Finalité | Base Légale | Conservation |
|--------|----------|-------------|--------------|
| Nom, prénom élève | Identification pointage | Contrat (scolarité) | Durée scolarité + 5 ans archives |
| Code QR élève | Pointage sans contact | Contrat | Durée scolarité + 5 ans |
| Email/Telephone élève | Contact famille (optionnel) | Consentement | Durée scolarité + 5 ans |
| Photo élève | Reconnaissance visuelle (optionnel) | Consentement explicite | Durée scolarité + 5 ans |
| Nom, prénom enseignant | Gestion emploi du temps | Contrat (emploi) | Durée contrat + 5 ans |
| Email enseignant | Notification, Auth | Contrat | Durée contrat + 5 ans |
| Données pointage (horodatage, statut) | Suivi assiduité | Intérêt légitime (sécurité/scolarité) | Année scolaire + 3 ans |
| Données financières (paiements, frais) | Gestion comptabilité | Obligation légale | 10 ans (comptabilité) |
| Logs audit | Traçabilité, sécurité | Intérêt légitime | 3 ans glissants |
| Logs authentification | Sécurité, détection fraude | Intérêt légitime | 1 an glissant |

### 1.2 Données Sensibles (Catégories Spéciales RGPD Art.9)
- **Photos élèves** : Données biométriques → Consentement explicite requis (formulaire distinct)
- **Données de santé** : Non collectées par UNIVIA (hors périmètre)
- **Données judiciaires** : Non collectées

---

## 2. Consentement

### 2.1 Types de Consentement

| Traitement | Type Consentement | Mécanisme | Révocation |
|------------|-------------------|-----------|------------|
| Photo élève | **Explicite, spécifique, éclairé** | Formulaire dédié à l'inscription (case à cocher séparée) | Suppression photo à tout moment |
| Email/Telephone familles | **Explicite** | Case à cocher à l'inscription | Modification profil / suppression |
| Communications marketing | **Explicite, opt-in** | Non implémenté (hors périmètre v1) | N/A |
| Cookies/Analytics | **Explicite** | Banner RGPD (non implémenté v1) | N/A |

### 2.2 Preuve de Consentement
- **Élèves** : Stocké dans `students.photo_url` (non-null = consentement) + champ `consent_photo_at` (TODO: ajouter colonne)
- **Enseignants** : `user_metadata.consent_photo_at` dans Auth
- **Audit trail** : `audit_logs` action `CONSENT_GIVEN` / `CONSENT_WITHDRAWN` (TODO: actions)

### 2.3 Consentement Mineurs
- **Âge seuil Guinée** : 16 ans (RGPD) / 13 ans (loi locale) → Appliquer le plus protecteur (16 ans)
- **Représentant légal** : Consentement parental requis pour < 16 ans
- **Vérification** : Champ `legal_guardian_consent` + `consent_date` (TODO)

---

## 3. Droits des Personnes Concernées

### 3.1 Droits Implémentés

| Droit | Implémentation | API/Processus |
|-------|----------------|---------------|
| **Accès** | Export données élève (CSV/JSON) | `/api/schools/[slug]/students/[id]/export` (TODO) |
| **Rectification** | Modification profil par admin/registrar | PATCH `/api/schools/[slug]/students/[id]` |
| **Effacement** | Anonymisation (pas suppression brute - intégrité référentielle) | Soft delete (`archived_at`) + anonymisation champs PII |
| **Limitation** | Suspension membership (`status=suspended`) | PATCH `/api/schools/[slug]/members/[userId]` |
| **Portabilité** | Export JSON structuré | TODO: endpoint `/export/gdpr` |
| **Opposition** | Refus traitement marketing (N/A v1) | N/A |

### 3.2 Processus de Demande
1. **Demande écrite** (email/formulaire) → Registrar/Directeur
2. **Vérification identité** (admin authentifié)
3. **Traitement sous 30 jours** (RGPD Art.12)
4. **Confirmation** + Audit log `PII_EXPORT` / `PII_ANONYMIZED`

---

## 4. Conservation et Suppression

### 4.1 Durées de Conservation

| Donnée | Durée Active | Archive | Suppression Définitive |
|--------|--------------|---------|------------------------|
| Profil élève | Durée scolarité | + 5 ans | Anonymisation (nom→hash, email→null) |
| Pointages | Année scolaire | + 3 ans | Agrégation statistique (anonymisée) |
| Finances (paiements/frais) | Année fiscale | + 10 ans | Obligation légale comptable |
| Audit logs | 3 ans glissants | — | Purge automatique (cron) |
| Photos élèves | Durée scolarité | + 5 ans | Suppression bucket + DB |
| Sessions Auth | 1 an (logs) | — | Purge auto Supabase |

### 4.2 Procédures de Suppression

| Déclencheur | Action | Acteur | Audit |
|-------------|--------|--------|-------|
| Fin scolarité (diplôme/abandon) | `archived_at = now()` + anonymisation PII | Registrar/Directeur | `PII_ANONYMIZED` |
| Révocation consentement photo | Suppression bucket + `photo_url = null` | Registrar | `CONSENT_WITHDRAWN` |
| Demande effacement (RGPD Art.17) | Anonymisation complète (hash ID, null PII) | Directeur + DPO | `PII_ERASED` |
| Fin contrat enseignant | `archived_at` + suspension membership | Directeur | `ACCOUNT_DISABLE` |

### 4.3 Anonymisation (vs Suppression)
> **Principe** : Préserver intégrité référentielle (pointages, finances) tout en supprimant PII.

```sql
-- Exemple anonymisation élève
UPDATE students SET
  nom = 'ANON-' || md5(id::text || 'salt'),
  prenom = NULL,
  email = NULL,
  telephone = NULL,
  photo_url = NULL,
  code_qr = 'ANON-' || id::text,
  archived_at = now()
WHERE id = $1 AND archived_at IS NOT NULL;
```

---

## 5. Sécurité des Données

### 5.1 Chiffrement
| Niveau | Implémentation |
|--------|----------------|
| **Au repos** | Supabase (PostgreSQL) : AES-256 géré par cloud provider |
| **En transit** | TLS 1.3 (Vercel + Supabase) |
| **Au niveau application** | Pas de chiffrement applicatif (pas de données ultra-sensibles) |
| **Bucket Storage** | SSE-S3 (Supabase géré) |

### 5.2 Contrôle d'Accès aux Données PII
| Rôle | Accès Profil Élève | Accès Photo | Export Données |
|------|-------------------|-------------|----------------|
| Directeur | ✅ École | ✅ École | ✅ École |
| Admin | ✅ École | ✅ École | ✅ École |
| Registrar | ✅ École | ✅ École | ✅ École |
| Accountant | ❌ | ❌ | ❌ |
| Teacher | ❌ (sauf ses cours) | ❌ | ❌ |
| DEV | ✅ Toutes (support) | ✅ Toutes (support) | ✅ Toutes (support) |

---

## 6. Transferts et Sous-traitance

### 6.1 Sous-traitants (Processeurs)

| Processeur | Localisation | Données Traitées | DPA/SCC |
|------------|--------------|------------------|---------|
| **Supabase** (DB, Auth, Storage) | UE (Francfort) / US | Toutes (DB, Auth, Storage) | DPA signé, SCC UE-US |
| **Vercel** (Hosting, Edge) | Global (Edge) | Logs, cache, build | DPA signé |
| **Expo** (EAS Build/Updates) | US | Code source, builds | DPA signé |

### 6.2 Transferts Hors UE
- **Supabase** : Hébergement possible US → SCC (Standard Contractual Clauses) signées
- **Vercel/Expo** : SCC signées
- **Mesure complémentaire** : Chiffrement au repos + minimisation données

---

## 7. Notification de Violation (Data Breach)

### 7.1 Procédure
1. **Détection** : Monitoring (Supabase alerts, Vercel logs, audit logs anormaux)
2. **Évaluation** (≤ 4h) : Nature, étendue, données concernées, risque pour personnes
3. **Notification CNIL/Autorité** (≤ 72h) : Si risque pour droits/libertés
3. **Notification Personnes** : Si risque élevé (communication claire, mesures prises)
4. **Documentation** : Registre incidents + rapport post-incident

### 7.2 Contacts
- **DPO (Data Protection Officer)** : TODO — à nommer avant pilote
- **Autorité Guinée** : Ministère Numérique / APDP (Autorité Protection Données)
- **Autorité UE** : CNIL (si données citoyens UE)

---

## 8. Registre des Traitements (ROPA - Art.30 RGPD)

| Traitement | Responsable | Finalité | Base Légale | Catégories Données | Destinataires | Durée | Mesures Sécurité |
|------------|-------------|----------|-------------|-------------------|---------------|-------|------------------|
| Gestion élèves | Établissement | Scolarité | Contrat | Identité, contact, photo, pointage | Staff scolaire, familles | Scolarité + 5a | RLS, TLS, RBAC |
| Pointage QR | Établissement | Assiduité | Intérêt légitime | Code QR, horodatage, statut | Staff scolaire | Année + 3a | RLS, TLS, HMAC QR |
| Finances | Établissement | Comptabilité | Obligation légale | Paiements, frais, dépenses | Comptabilité, Direction | 10 ans | RLS, TLS, RBAC |
| Authentification | UNIVIA | Sécurité | Intérêt légitime | Email, hash pwd, sessions, IP | Supabase Auth | 1 an | bcrypt, JWT RS256, HttpOnly |
| Audit/Logs | UNIVIA | Sécurité, conformité | Intérêt légitime | Actions, acteurs, entités, anciennes/nouvelles valeurs | DEV, Direction | 3 ans | RLS, append-only, TLS |

---

## 9. DPO et Gouvernance

### 9.1 Rôles
| Rôle | Responsable | Contact |
|------|-------------|---------|
| **DPO** | TODO — À nommer avant pilote | TBD |
| **Directeur Sécurité** | CTO UNIVIA | TBD |
| **Registrars Établissements** | Par école | Par école |

### 9.2 Formation
- **Staff technique** : Sécurité code, RLS, gestion secrets (annuelle)
- **Staff administratif** : RGPD, droits personnes, procédures breach (annuelle)
- **Nouveaux arrivants** : Onboarding sécurité (obligatoire)

---

## 10. Checklist Conformité (Pré-Pilote)

| Élément | Statut | Preuve |
|---------|--------|--------|
| Registre traitements (ROPA) | ✅ Documenté | `docs/PRIVACY_COMPLIANCE.md` |
| DPA sous-traitants | ⚠️ Partiel | Supabase/Vercel/Expo signés |
| Consentement photo élève | ⚠️ TODO | Colonne `consent_photo_at` manquante |
| Consentement mineures | ⚠️ TODO | Champ `legal_guardian_consent` manquant |
| Procédure effacement | ⚠️ Partiel | Soft delete + anonymisation (TODO endpoint) |
| Portabilité données | ❌ TODO | Export JSON/CSV manquant |
| Registre violations | ⚠️ Partiel | Audit logs + monitoring (TODO procédure formelle) |
| DPO nommé | ❌ TODO | Avant pilote |
| DPA signés | ✅ | Supabase, Vercel, Expo |
| Formation staff | ❌ TODO | Plan à définir |

---

## 11. Actions Prioritaires (Avant Pilote)

1. **Nommer DPO** + publier coordonnées
2. **Ajouter colonnes consentement** : `consent_photo_at`, `legal_guardian_consent`, `consent_date`
3. **Implémenter endpoints RGPD** : `/export/gdpr`, `/anonymize/[id]`
4. **Finaliser DPA** : Vérifier tous sous-traitants (Expo EAS, etc.)
5. **Procédure breach formelle** : Documenter + tester (exercice table-top)
6. **Formation DPO + staff** : Session pré-pilote
6. **Audit DPA fournisseurs** : Vérifier tous les SCC/DPAs signés

---

**Document vivant** — À réviser à chaque changement de périmètre ou réglementation.