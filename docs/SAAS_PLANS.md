# UNIVIA — Catalogue SaaS et limites des forfaits

**État : proposition de lancement à valider commercialement et techniquement.**  
**Mise à jour : 8 décembre 2026.**

## Décisions issues de Notion

- Trois forfaits : Starter, Professionnel et Entreprise.
- Un abonnement couvre un établissement ; plusieurs établissements utilisent la plateforme mutualisée mais restent des tenants séparés et facturés séparément.
- Les modules et quotas varient selon le forfait.
- Après échéance, une période de grâce de sept jours doit précéder la suspension des opérations métier. Les données ne doivent jamais être supprimées à cause d'un défaut de paiement.
- La reprise doit dépendre d'une confirmation de paiement côté serveur.

Les documents Notion ne valident aucun prix. Les tarifs mensuels et annuels des forfaits ci-dessous restent donc `NULL` / « À définir ». Les anciens montants présents dans les premières données de référence ne sont pas des prix approuvés.

**Licence annuelle pilote (décision Patrick, #208)** : 2 000 000 GNF par an et par école, postes illimités dans l'établissement, synchronisation et sauvegarde cloud incluses, 30 jours de grâce puis lecture seule. Prix d'abord décidé le 2026-12-23 à titre provisoire, confirmé **définitif pour le pilote le 2026-12-30**. Source de vérité code : `src/lib/public-pricing.ts`. Ce prix de licence ne valide ni les prix des forfaits Starter/Professionnel/Entreprise, ni les taxes, ni la matrice des modules, qui restent à valider par le propriétaire produit.

## Matrice de lancement proposée

| Limite ou module | Starter | Professionnel | Entreprise |
| --- | ---: | ---: | ---: |
| Établissements par abonnement | 1 | 1 | 1 |
| Comptes utilisateurs | 3 | 15 | 50 |
| Étudiants actifs | 100 | 1 000 | 5 000 |
| Stockage | 1 Go | 5 Go | 25 Go |
| Cœur UNIVIA | Oui | Oui | Oui |
| Académique essentiel (dossiers, cours, horaires, présences) | Oui | Oui | Oui |
| Académique avancé (notes, décisions, LMD) | Non | Oui | Oui |
| Finances et comptabilité | Non | Oui | Oui |
| Administration avancée | Non | Oui | Oui |
| Communication | Non | Non | Oui |
| Admissions | Non | Non | Oui* |

* Le module Entreprise « Admissions » ne doit être présenté comme opérationnel et activé que lorsque ses flux, les permissions serveur/RLS et le stockage documentaire auront été livrés et validés en Production.

### Starter — strict minimum

Inclus : comptes de base, fiches étudiants essentielles, classes, cours, emploi du temps, pointage QR et registre quotidien des présences. Les notes, décisions académiques, validations et fonctions LMD sont exclues de Starter.

Exclus : module Finances, administration avancée (gestion d'équipe étendue, audit et imports), communication, admissions, fonctions premium et support prioritaire.

### Professionnel

Tout Starter, plus notes, décisions académiques, validations et fonctions LMD ; frais de scolarité, encaissements, reçus, dépenses et synthèses financières ; gestion d'équipe, rôles, paramètres, audit et imports.

### Entreprise

Tout Professionnel, plus notifications, messagerie, documents et workflow d'admission, uniquement à mesure que ces modules sont livrés et franchissent leurs tests de sécurité et leurs gates de production.

## Mise en œuvre et limites

La migration `20261225000004_refine_saas_plan_catalog.sql` prépare les plafonds et la matrice dans le schéma cible. Elle n'a pas été appliquée à Supabase Production.

Le code `requireModuleAccess` existe, mais il n'est pas encore appliqué à tous les points d'entrée métier. Les statuts et transitions d'abonnement ne couvrent pas encore correctement les états actif, essai, grâce, suspendu et expiré ; la suspension doit bloquer les opérations métier tout en laissant au rôle autorisé les actions de facturation et de réactivation. Il faut aussi calculer et faire respecter les quotas réellement utilisés, côté serveur, et empêcher tout contournement via API, tâches planifiées, mobile, export ou RPC.

Ces plafonds sont des propositions commerciales de départ, pas des garanties de capacité matérielle, de disponibilité ou de SLA. Ils seront ajustés après mesure de consommation et tests de charge du pilote.
