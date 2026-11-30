# Architecture Decision Records (ADR) — UNIVIA

Les ADR documentent les décisions d'architecture qui doivent rester cohérentes entre application web, PWA, application mobile, API, Supabase et processus de livraison.

## Décisions

| ADR | Décision | Statut |
| --- | --- | --- |
| [ADR-0001](0001-single-school-identity.md) | Identité scolaire et appartenance single à un établissement | Accepté |
| [ADR-0002](0002-permissions-and-entitlements.md) | Séparer rôles, permissions et entitlements commerciaux | Accepté |

## Règles de gouvernance

- Une ADR acceptée est un contrat d'architecture ; elle ne signifie pas que le code la respecte déjà.
- Toute divergence entre comportement existant et ADR doit être traitée par une issue/PR dédiée avec tests de conformité.
- Modifier une décision acceptée exige une nouvelle ADR ou une mise à jour revue, avec justification et conséquences.
- Les décisions non validées par le propriétaire produit ou l'établissement restent explicitement ouvertes.
- Les migrations Supabase Production exigent autorisation explicite, sauvegarde vérifiée, plan d'exécution/retour et revue humaine.

## Références

- [Glossaire métier](../../metier/glossaire-metier.md)
- [Architecture produit](../../produit-architecture.md)
- [Roadmap #140](https://github.com/sudomarc/UNIVIA/issues/140)
- [Epic architecture #141](https://github.com/sudomarc/UNIVIA/issues/141)
