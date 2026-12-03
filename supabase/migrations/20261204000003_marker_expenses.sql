-- Marker de réconciliation : table expenses
-- Tables concernées : expenses
-- Migration source : 2026-11-16_depenses.sql (ancien format)
-- Aucune opération DDL — uniquement marker d'historique
-- Cette migration confirme que expenses (id, libelle, categorie, montant_gnf, date_depense, note)
-- existe déjà en Production avec school_id, FK, RLS et index correspondants
SELECT 1;