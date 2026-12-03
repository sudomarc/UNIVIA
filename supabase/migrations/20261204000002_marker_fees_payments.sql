-- Marker de réconciliation : tables fees et payments
-- Tables concernées : fees, payments
-- Migration source : 2026-11-16_frais_scolarite.sql (ancien format)
-- Aucune opération DDL — uniquement marker d'historique
-- Cette migration confirme que fees (id, classe_id, libelle, annee_scolaire, montant_gnf, echeance)
-- et payments (id, student_id, fee_id, montant_gnf, recu_le, note) existent déjà en Production
-- avec school_id, FK, RLS et index correspondants
SELECT 1;