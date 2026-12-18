-- UNIVIA — Statut d'abonnement expiré stockable (#210).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Le cycle de vie (#210) définit l'état expiré, mais la contrainte
-- d'origine de school_subscriptions ne l'autorisait pas : une transition
-- plateforme vers expired aurait échoué en base. Élargissement seul,
-- aucune donnée modifiée.

begin;

alter table public.school_subscriptions
  drop constraint if exists school_subscriptions_status_check;
alter table public.school_subscriptions
  add constraint school_subscriptions_status_check
  check (status in ('active', 'past_due', 'cancelled', 'paused', 'trial', 'expired'));

commit;
