-- UNIVIA — Notifications : WhatsApp d'abord, SMS en secours (#221).
-- Décision Patrick du 2026-12-30. Migration additive, application
-- Production uniquement après autorisation explicite, sauvegarde
-- vérifiée, plan de retour et revue humaine (#130).
--
-- Seuls les défauts des NOUVELLES lignes de préférences changent :
-- WhatsApp (principal) et SMS (secours) activés. Les préférences déjà
-- enregistrées ne sont pas modifiées. Aucun numéro n'est deviné : sans
-- phone_e164 explicite, l'outbox supprime et journalise. L'envoi reste
-- simulé (real_send = false, contrainte du bloc F) tant que le
-- fournisseur et le coût de l'envoi réel ne sont pas décidés.

begin;

alter table public.user_notification_preferences
  alter column whatsapp_enabled set default true,
  alter column sms_enabled set default true;

commit;
