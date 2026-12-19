-- UNIVIA — Lecture abonnement par les membres actifs de l'école.
-- requireModuleAccessFromSchoolAccess lit school_subscriptions avec le
-- jeton de l'utilisateur : sans policy SELECT pour tous les rôles
-- membres (agent de pointage, scolarité, enseignant...), le scan et les
-- modules non-core restaient bloqués « abonnement_inactif_ou_expire »
-- même avec un abonnement actif. Lecture seule, tenant strict ;
-- écriture toujours réservée director/admin et plateforme.

begin;

drop policy if exists "school members read own subscription"
  on public.school_subscriptions;
create policy "school members read own subscription"
  on public.school_subscriptions
  for select to authenticated
  using (exists (
    select 1 from public.school_memberships m
    where m.school_id = school_subscriptions.school_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
  ));

commit;
