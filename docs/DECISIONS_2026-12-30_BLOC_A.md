# Décisions Patrick — 2026-12-30 02:41 Africa/Conakry (bloc A)

Consignées sur les issues concernées et implémentées en simulation /
préparation sûre. Aucune mutation Production, aucun envoi réel, aucune
donnée réelle dans cette livraison.

| Décision | Issue | État après livraison |
| --- | --- | --- |
| Notifications : WhatsApp d'abord, SMS en secours | #221 | Politique centrale `MESSAGE_CHANNEL_POLICY`, défauts WhatsApp+SMS activés (base, API, UI), outbox/dédup/retry/journal existants réutilisés, simulation honnête `real_send=false`. Fournisseur et coût de l'envoi réel restent à décider. |
| Prix licence 2 000 000 GNF/an/école définitif pour le pilote | #208 | `src/lib/public-pricing.ts` (`status: definitif_pilote`, confirmé 2026-12-30), page `/tarifs`, `docs/SAAS_PLANS.md`, `docs/WINDOWS_FIRST_RUN_SETUP.md`. Prix des forfaits, taxes et matrice toujours non validés ; formule en lecture seule inchangée. |
| Crédit étudiant expire en fin d'année scolaire | #303 | Lots FIFO avec `expires_on` = fin de l'année scolaire en cours, écriture `credit_expired` idempotente, affectation qui solde les lots expirés avant calcul, clôture explicite comptabilité seule. Migration `20270104000000` à appliquer en Production sous autorisation (#130). |
| Photos élèves : privatiser avec sauvegarde/rollback dès le jeton Supabase renouvelé | #162 | Runbook `docs/STUDENT_PHOTOS_STORAGE_MIGRATION.md`, migration gated `20270104000200` (échec explicite si bucket legacy non vide), route d'URL signée durcie. Exécution Production en attente du jeton renouvelé + sauvegarde vérifiée. |
| Dérogation CI explicite pour #308 | #308 | Fermeture sur preuve locale (harnais PostgreSQL éphémère) + preuve Production du 2026-12-24, CI GitHub bloquée par la facturation et workflows désactivés. Aucune CI présentée comme verte. |
