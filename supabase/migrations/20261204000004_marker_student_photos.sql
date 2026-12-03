-- Marker de réconciliation : colonne photo_url sur students
-- Tables concernées : students
-- Migration source : 2026-11-24_student_photo_url.sql + 20261124133350_restore_student_profile_demo_photos.sql + 20261124134547_use_public_student_photo_assets.sql
-- Aucune opération DDL — uniquement marker d'historique
-- Cette migration confirme que students.photo_url existe déjà en Production
-- et que les photos de démo ont été restaurées/utilisent les assets publics
SELECT 1;