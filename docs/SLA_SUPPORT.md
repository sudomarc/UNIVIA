# UNIVIA — Niveaux de Service, Limites et Engagements Support

**Issue** : #239 — Définir les niveaux de service, limites et engagements de support avant contrat  
**Date** : 2026-12-01  
**Version** : 1.0

---

## Principe

Ce document définit les **SLA (Service Level Agreements)**, limites techniques et engagements de support UNIVIA. Il est **contractuel** — toute signature de contrat client implique acceptation de ce document.

---

## 1. Disponibilité de Service (Uptime)

### 1.1 Objectifs de Disponibilité

| Composant | Objectif | Mesure | Pénalité si < Objectif |
|-----------|----------|--------|------------------------|
| **Application Web** (Dashboard) | 99.5% / mois | HTTP 200 sur `/dashboard` | Crédit 5% mensuel par 0.1% manquant |
| **API REST** (tous endpoints) | 99.5% / mois | HTTP 2xx/4xx (pas 5xx) | Crédit 5% mensuel par 0.1% manquant |
| **PWA Scanner** | 99.9% / mois | Page charge + scan fonctionne | Crédit 10% mensuel par 0.1% manquant |
| **Base de Données** (Supabase) | 99.95% / mois | Connexion + requêtes < 5s | Selon SLA Supabase |

### 1.2 Exclusions (Ne compte pas dans downtime)
- Maintenance planifiée (fenêtre : Dimanche 02:00-06:00 UTC, max 2h/mois)
- Force majeure (catastrophe naturelle, guerre, grève fournisseur)
- Problèmes réseau client / FAI / DNS
- Abus / dépassement quotas (voir §3)
- Déploiements zero-downtime (rolling)

### 1.3 Mesure
- Monitoring : Vercel Analytics + Supabase Dashboard + UptimeRobot (toutes les 1 min)
- Rapports mensuels automatiques envoyés au client

---

## 2. Performance

### 2.1 Temps de Réponse Cibles (p95)

| Endpoint Type | Cible p95 | Alerte si > |
|---------------|-----------|-------------|
| GET Dashboard (HTML) | 800 ms | 2 s |
| GET API List (paginée) | 500 ms | 1.5 s |
| POST Scan QR | 300 ms | 1 s |
| POST Paiement/Dépense | 800 ms | 2 s |
| Export CSV (≤ 10k lignes) | 3 s | 10 s |
| Auth Login | 1 s | 3 s |

### 2.2 Temps de Réponse Scanner PWA
- **En ligne** : Scan → Confirmation < 500 ms (p95)
- **Hors ligne** : Mise en file < 50 ms (local IndexedDB)
- **Synchro** : 100 entrées < 5 s (réseau 3G)

---

## 3. Quotas et Limites Techniques

### 3.1 Quotas par École (locataires)

| Ressource | Limite | Action si dépassé |
|-----------|--------|-------------------|
| **Élèves actifs** | 5 000 | Bloque création → Upgrade plan |
| **Professeurs actifs** | 500 | Bloque création → Upgrade plan |
| **Cours actifs** | 1 000 | Bloque création → Upgrade plan |
| **Scans/jour** | 50 000 | Rate limiting doux (429) |
| **Stockage photos élèves** | 2 Go | Bloque upload → Nettoyage/Upgrade |
| **Stockage documents (school-documents)** | 5 Go | Bloque upload → Nettoyage/Upgrade |
| **Stockage admissions** | 2 Go | Bloque upload → Nettoyage/Upgrade |
| **Appels API/jour** | 100 000 | Rate limiting (429) |
| **Exports CSV/jour** | 50 | File d'attente (async) |

### 3.2 Quotas Plateforme (Globaux)

| Ressource | Limite | Action |
|-----------|--------|--------|
| **Écoles totales** | 100 | Nouveaux clients → Liste d'attente |
| **Utilisateurs totaux** | 50 000 | Scaling vertical Supabase |
| **Stockage global** | 200 Go | Scaling stockage Supabase |

### 3.3 Limites Techniques Dur (Non négociables)

| Limite | Valeur | Raison |
|--------|--------|--------|
| Taille upload unique | 10 Mo | Supabase Storage |
| Lignes CSV export max | 50 000 | Mémoire Node.js |
| Batch import élèves | 500 | Transaction atomicité |
| Profondeur pagination | 1 000 pages | Performance curseur |
| Session durée max | 24h | Sécurité (refresh token) |
| Mot de passe | 12-72 chars UTF-8 | Sécurité |

---

## 4. Support Client

### 4.1 Niveaux de Support

| Niveau | Description | Canal | Délai Première Réponse | Disponibilité |
|--------|-------------|-------|------------------------|---------------|
| **L1 - Standard** | Questions usage, bugs non-bloquants | Email / Portail | 4h ouvrées | Lun-Ven 9h-18h (GMT) |
| **L2 - Prioritaire** | Bug bloquant, perte fonctionnelle | Email + Téléphone | 1h ouvrée | Lun-Ven 9h-18h (GMT) |
| **L3 - Critique** | Perte données, indisponibilité >15min | Téléphone + Escalade | 15 min | 24/7 (astreinte) |

### 4.2 Classification Incidents

| Sévérité | Critères | Exemples | Objectif Résolution |
|----------|----------|----------|---------------------|
| **S1 - Critique** | Service indisponible, perte données, faille sécurité | DB down, auth broken, breach | 4h (contournement) / 24h (fix) |
| **S2 - Majeur** | Fonctionnalité majeure cassée, impact métier fort | Export CSV broken, scan ne marche pas | 8h (contournement) / 48h (fix) |
| **S3 - Mineur** | Bug UI, erreur mineure, contournement possible | Alignement CSS, message erreur confus | 5 jours ouvrés |
| **S4 - Demande** | Amélioration, question, feature request | Nouveau champ, rapport personnalisé | Selon roadmap |

### 4.3 Processus Signalement

1. **Client** → Portail support / Email `support@univia.school`
2. **Auto-réponse** : Accusé réception + numéro ticket + niveau estimé
3. **Triage** (≤ 30 min ouvrées) : Confirmation sévérité, assignation
3. **Communication** : Mise à jour toutes les 2h (S1) / 8h (S2) / 24h (S3)
4. **Résolution** : Test fix → Validation client → Clôture
5. **Post-mortem** (S1 uniquement) : Rapport sous 5 jours

### 4.4 Exclusions Support
- Formation utilisateurs (voir §6)
- Développement spécifique (custom)
- Intégration tiers non certifiées
- Problèmes infrastructure client (réseau, DNS, device)
- Récupération données supprimées par client (sans backup)

---

## 5. Maintenance et Déploiements

### 5.1 Maintenance Planifiée

| Type | Fréquence | Fenêtre | Notification |
|------|-----------|---------|--------------|
| **Correctifs sécurité** | Selon CVE critique | Immédiate (si critique) | Email urgence |
| **Maintenance mensuelle** | 1×/mois | Dimanche 02:00-06:00 UTC | Email J-7 + J-1 |
| **Upgrade majeure** | 1×/trimestre | Samedi 22:00 - Dimanche 06:00 UTC | Email J-14 + formation |

### 5.2 Déploiements Applicatifs

- **Fréquence** : Hebdomadaire (mardi) + hotfix au besoin
- **Méthode** : Zero-downtime (Vercel rolling + Supabase migrations backward-compatible)
- **Rollback** : Automatique si health check échoue (< 5 min)
- **Notification** : Changelog email + in-app banner

---

## 6. Formation et Onboarding

### 6.1 Inclus dans Contrat Standard

| Formation | Durée | Format | Participants |
|-----------|-------|--------|--------------|
| **Admin/Dirigeant** | 2h | Visio + supports | 1-2 pers. |
| **Équipe pédagogique** | 3h | Présentiel/Visio | 5-15 pers. |
| **Comptabilité** | 2h | Visio + exercices | 1-3 pers. |
| **Agents pointage** | 1h | Présentiel (recommandé) | 3-10 pers. |

### 6.2 Formation Supplémentaire (Optionnelle)

| Formation | Durée | Coût |
|-----------|-------|------|
| Refresher (6 mois) | 1h | Inclus 1×/an |
| Nouveaux arrivants | 2h | 200€/session |
| Personnalisation avancée | 4h | 500€/jour |
| Formateur interne (Train-the-trainer) | 1 jour | 1 000€ |

---

## 7. Sécurité et Conformité

### 7.1 Engagements Sécurité

| Mesure | Statut | Fréquence |
|--------|--------|-----------|
| Chiffrement TLS 1.3 | ✅ Actif | Continu |
| Chiffrement au repos (Supabase) | ✅ Actif | Continu |
| RLS PostgreSQL (isolation tenant) | ✅ Actif | Continu |
| Audit logs (column-level) | ✅ Actif | Continu |
| Scan dépendances (npm audit) | ✅ CI à chaque PR | Quotidien |
| Test pénétration | 📅 Annuel | Annuel |
| Revue code sécurité | ✅ CI + revue humaine | À chaque PR |

### 7.2 Conformité RGPD

| Droit | Implémentation | Délai |
|-------|----------------|-------|
| Accès (Art. 15) | Endpoint `/export/gdpr` | 30 jours |
| Rectification (Art. 16) | Dashboard admin + API | Immédiat |
| Effacement (Art. 17) | Archivage + anonymisation | 30 jours |
| Portabilité (Art. 20) | Export JSON/CSV complet | 30 jours |
| Limitation (Art. 18) | Suspension compte | Immédiat |
| Opposition (Art. 21) | Opt-out marketing | Immédiat |

### 7.3 Sous-traitants (Data Processing Agreement)

| Fournisseur | Service | Localisation | DPA |
|-------------|---------|--------------|-----|
| Supabase | DB + Auth + Storage | EU (Fr) / US | ✅ Signé |
| Vercel | Hosting Web + Edge | EU / US | ✅ Signé |
| Expo (EAS) | Build Mobile | US | ✅ Signé |
| GitHub | Code + CI/CD | US | ✅ Signé |

---

## 8. Gestion des Incidents Majeurs (Breach)

### 8.1 Procédure (Conforme Art. 33-34 RGPD)

1. **Détection** → Alerte monitoring / Signalement client
2. **Confirmation** (≤ 1h) → Équipe sécurité + DPO
3. **Évaluation** (≤ 4h) → Données concernées, risques, gravité
4. **Notification CNIL** (≤ 72h) → Si risque pour droits/libertés
5. **Notification personnes** (≤ 72h) → Si risque élevé
6. **Containment** → Isolation, rotation secrets, correctif
7. **Investigation** → Cause racine, étendue, preuves
8. **Remédiation** → Correctif, validation, monitoring renforcé
9. **Post-mortem** (≤ 5 jours) → Rapport + plan correctif

### 7.2 Contacts Urgence

| Rôle | Contact | Disponibilité |
|------|---------|---------------|
| **DPO** | dpo@univia.school / +224 XX XX XX XX | 24/7 |
| **Tech Lead** | tech@univia.school / +224 XX XX XX XX | 24/7 |
| **Mainteneur** | marco@univia.school | 24/7 |

---

## 9. Modifications du SLA

- Toute modification nécessite **avenant contractuel** signé par les deux parties
- Notification **30 jours** avant entrée en vigueur
- Versioning : `SLA_v{majeure}.{mineure}` (ex: v1.0, v1.1, v2.0)
- Historique joint au contrat

---

## 10. Résiliation et Fin de Service

### 10.1 Préavis
- **Client** : 3 mois (écrit)
- **UNIVIA** : 6 mois (sauf faute grave client : immédiat)

### 10.2 Export Données (Obligatoire à la résiliation)
| Données | Format | Délai |
|---------|--------|-------|
| Base complète (schéma + données) | SQL dump + CSV par table | 30 jours |
| Photos élèves | ZIP (structure school_id/élève/) | 30 jours |
| Documents (school-documents) | ZIP | 30 jours |
| Audit logs | CSV/JSON | 30 jours |

### 10.3 Suppression
- Suppression définitive **90 jours** après résiliation effective
- Confirmation écrite de destruction

---

## 11. Annexes

| Annexe | Description |
|--------|-------------|
| **Annexe A** | Grille tarifs (plans, overages, formations) |
| **Annexe B** | DPA (Data Processing Agreement) type |
| **Annexe C** | Checklist onboarding client |
| **Annexe D** | Template rapport incident mensuel |
| **Annexe E** | Matrice RACI support |

---

## 12. Signature

**UNIVIA (Fournisseur)**
```
Nom: _________________________
Titre: _______________________
Date: ________________________
Signature: ___________________
```

**CLIENT (Établissement)**
```
Nom établissement: _________________________
Représentant légal: _______________________
Titre: _________________________
Date: ________________________
Signature: ___________________
```

---

**Version** : 1.0 — 2026-12-01  
**Prochaine révision** : 2027-03-01 ou à signature prochain contrat