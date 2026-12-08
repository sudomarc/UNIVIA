-- UNIVIA: forfaits à trois niveaux et plafonds de lancement.
-- Mise à jour additive : ne modifie ni abonnement existant ni données Production.
-- À appliquer uniquement après revue, backup vérifié et procédure de rollback approuvée.

begin;

-- Les prix sont inconnus/non approuvés à ce stade : NULL signifie "à définir",
-- contrairement à 0 qui signifierait explicitement gratuit.
alter table public.plans
  alter column price_monthly_gnf drop not null,
  alter column price_yearly_gnf drop not null;

do $
begin
  if (
    select count(*) from public.plans
    where code in ('starter', 'professional', 'enterprise')
  ) <> 3 then
    raise exception 'Expected all three reference plans before applying SaaS plan catalog update';
  end if;
end;
$;

-- Sépare les fonctions académiques minimales (Starter) des notes/LMD.
insert into public.modules (code, name, description, category, is_core, sort_order)
values (
  'academic_advanced',
  'Académique avancé',
  'Notes, décisions académiques, validations et LMD',
  'academic',
  false,
  15
)
on conflict (code) do update set
  name = excluded.name,
  description = excluded.description,
  category = excluded.category,
  is_core = false,
  sort_order = excluded.sort_order,
  updated_at = now();

update public.plans
set
  name = 'Starter',
  description = 'Socle opérationnel : comptes de base, gestion académique essentielle et pointage QR',
  price_monthly_gnf = null,
  price_yearly_gnf = null,
  max_schools = 1,
  max_users_per_school = 3,
  max_students_per_school = 100,
  max_storage_gb = 1,
  updated_at = now()
where code = 'starter';

update public.plans
set
  name = 'Professionnel',
  description = 'Gestion académique, financière et administration avancée',
  price_monthly_gnf = null,
  price_yearly_gnf = null,
  max_schools = 1,
  max_users_per_school = 15,
  max_students_per_school = 1000,
  max_storage_gb = 5,
  updated_at = now()
where code = 'professional';

update public.plans
set
  name = 'Entreprise',
  description = 'Tous les modules, dont communication et admissions sous réserve de disponibilité',
  price_monthly_gnf = null,
  price_yearly_gnf = null,
  max_schools = 1,
  max_users_per_school = 50,
  max_students_per_school = 5000,
  max_storage_gb = 25,
  updated_at = now()
where code = 'enterprise';

-- Recalcule explicitement toute la matrice pour éviter que les anciennes
-- associations (notamment communication dans Professionnel) restent incluses.
with desired as (
  select
    p.id as plan_id,
    m.id as module_id,
    case
      when p.code = 'starter' then m.code in ('core', 'academic')
      when p.code = 'professional' then m.code in ('core', 'academic', 'academic_advanced', 'finance', 'admin')
      when p.code = 'enterprise' then m.code in ('core', 'academic', 'academic_advanced', 'finance', 'admin', 'communication', 'admissions')
      else false
    end as is_included
  from public.plans p
  cross join public.modules m
  where p.code in ('starter', 'professional', 'enterprise')
)
insert into public.plan_modules (plan_id, module_id, is_included)
select plan_id, module_id, is_included
from desired
on conflict (plan_id, module_id)
do update set is_included = excluded.is_included;

-- Recalcule les entitlements existants après la modification des quotas/matrices.
-- La fonction ne change pas les abonnements ni leurs périodes de facturation.
do $
declare
  v_subscription record;
begin
  for v_subscription in
    select school_id from public.school_subscriptions
  loop
    perform private.refresh_school_entitlements(v_subscription.school_id);
  end loop;
end;
$;

commit;
