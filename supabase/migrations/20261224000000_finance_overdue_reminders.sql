-- UNIVIA — suivi des échéances et relances financières (Issue #316)
-- Migration additive. Ne prend aucune décision de sanction ni de blocage.
--
-- Objectifs :
--   * distinguer un paiement validé d'un paiement en attente/rejeté/annulé ;
--   * permettre l'annulation explicite d'une obligation (frais) ;
--   * conserver l'historique idempotent des relances (destinataire, canal,
--     date, motif, résultat, tentatives, prochaine tentative) ;
--   * stocker les règles d'alerte par établissement ;
--   * réserver la lecture des détails financiers à la Comptabilité.
--
-- Dépend de 20261215000000_finance_installments_payment_methods.sql pour les
-- crédits/bourses et de 20261207000000_notifications_event_log.sql pour les
-- notifications métier (l'insertion du template est conditionnelle).

begin;

-- ============================================================================
-- 1. STATUT DES PAIEMENTS
-- Seuls les paiements validés réduisent le montant exigible. La valeur par
-- défaut préserve le comportement des enregistrements existants.
-- ============================================================================

alter table public.payments
  add column if not exists status text not null default 'validated';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.payments'::regclass
      and conname = 'payments_status_check'
  ) then
    alter table public.payments
      add constraint payments_status_check
      check (status in ('pending', 'validated', 'rejected', 'cancelled'));
  end if;
end;
$$;

alter table public.payments
  add column if not exists validated_at timestamptz,
  add column if not exists validated_by uuid references auth.users(id) on delete set null,
  add column if not exists rejection_reason text;

create index if not exists payments_school_status_idx
  on public.payments (school_id, status);

-- ============================================================================
-- 2. ANNULATION EXPLICITE D'UNE OBLIGATION
-- Une obligation annulée n'est ni exigible ni relancée. Aucun accès n'est
-- modifié par cette annulation.
-- ============================================================================

alter table public.fees
  add column if not exists status text not null default 'active';
alter table public.fees
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by uuid references auth.users(id) on delete set null,
  add column if not exists cancellation_reason text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.fees'::regclass
      and conname = 'fees_status_check'
  ) then
    alter table public.fees
      add constraint fees_status_check
      check (status in ('active', 'cancelled'));
  end if;
end;
$$;

create index if not exists fees_school_status_idx
  on public.fees (school_id, status);

-- ============================================================================
-- 3. RÈGLES D'ALERTE PAR ÉTABLISSEMENT
-- Les colonnes sont volontairement simples et additives aux paramètres
-- existants. La configuration est réservée aux rôles financiers autorisés.
-- ============================================================================

create table if not exists public.finance_alert_settings (
  school_id uuid primary key references public.schools(id) on delete cascade,
  student_alerts_enabled boolean not null default true,
  accountant_alerts_enabled boolean not null default true,
  student_channels text[] not null default '{email}'
    check (student_channels <@ array['email', 'sms', 'in_app']::text[]),
  business_days_only boolean not null default false,
  non_working_weekdays smallint[] not null default '{0}'
    check (non_working_weekdays <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  min_days_overdue integer not null default 0 check (min_days_overdue between 0 and 365),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.finance_alert_settings enable row level security;

revoke all on public.finance_alert_settings from anon, authenticated;
grant select, insert, update on public.finance_alert_settings to authenticated;
grant all on public.finance_alert_settings to service_role;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'finance_alert_settings'
      and policyname = 'finance roles read alert settings'
  ) then
    create policy "finance roles read alert settings" on public.finance_alert_settings
      for select to authenticated
      using (
        school_id = (select private.current_school_id())
        and (select private.current_school_role()) in ('accountant', 'director', 'admin')
      );
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'finance_alert_settings'
      and policyname = 'accountants manage alert settings'
  ) then
    create policy "accountants manage alert settings" on public.finance_alert_settings
      for all to authenticated
      using (
        school_id = (select private.current_school_id())
        and (select private.current_school_role()) = 'accountant'
      )
      with check (
        school_id = (select private.current_school_id())
        and (select private.current_school_role()) = 'accountant'
      );
  end if;
end;
$$;

-- ============================================================================
-- 4. HISTORIQUE PERSISTANT DES RELANCES
-- Une ligne = une relance pour une obligation, un destinataire et un canal.
-- La clé d'idempotence unique empêche les doublons ; les tentatives et la
-- prochaine échéance de retry permettent de reprendre un envoi échoué.
-- ============================================================================

create table if not exists public.finance_reminders (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid references public.students(id) on delete cascade,
  fee_id uuid references public.fees(id) on delete set null,
  recipient_type text not null check (recipient_type in ('student', 'accountant')),
  recipient_user_id uuid references auth.users(id) on delete set null,
  recipient_label text,
  channel text not null check (channel in ('in_app', 'email', 'push', 'sms')),
  reason text not null check (reason in ('echeance_depassee', 'echeance_proche', 'relance_manuelle')),
  result text not null default 'pending'
    check (result in ('pending', 'sent', 'failed', 'skipped', 'cancelled')),
  attempts integer not null default 0 check (attempts >= 0),
  amount_gnf bigint not null default 0 check (amount_gnf >= 0),
  due_date date,
  last_attempt_at timestamptz,
  next_attempt_at timestamptz,
  error_code text,
  metadata jsonb not null default '{}'::jsonb,
  notification_id uuid,
  idempotency_key text not null check (length(idempotency_key) between 8 and 128),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists finance_reminders_school_idempotency_uidx
  on public.finance_reminders (school_id, idempotency_key);
create index if not exists finance_reminders_school_idx
  on public.finance_reminders (school_id, created_at desc);
create index if not exists finance_reminders_retry_idx
  on public.finance_reminders (school_id, result, next_attempt_at)
  where result in ('pending', 'failed');
create index if not exists finance_reminders_student_idx
  on public.finance_reminders (student_id, due_date);

alter table public.finance_reminders enable row level security;

revoke all on public.finance_reminders from anon, authenticated;
grant select on public.finance_reminders to authenticated;
grant all on public.finance_reminders to service_role;

-- Les détails de relance contiennent des informations financières :
-- seul le rôle Comptabilité du tenant courant peut les lire et les gérer.
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'finance_reminders'
      and policyname = 'accountants read finance reminders'
  ) then
    create policy "accountants read finance reminders" on public.finance_reminders
      for select to authenticated
      using (
        school_id = (select private.current_school_id())
        and (select private.current_school_role()) = 'accountant'
      );
  end if;
end;
$$;

-- Reminder history is read-only to browser sessions. Server service_role code
-- owns state transitions and delivery attempts after explicit API authorization.

-- Trigger updated_at commun (fonction créée par la migration finance 20261215).
create or replace function private.set_updated_at_finance_alerts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

revoke all on function private.set_updated_at_finance_alerts() from public, anon, authenticated;

do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.finance_alert_settings'::regclass
      and tgname = 'set_updated_at_finance_alert_settings'
      and not tgisinternal
  ) then
    create trigger set_updated_at_finance_alert_settings
      before update on public.finance_alert_settings
      for each row execute function private.set_updated_at_finance_alerts();
  end if;

  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.finance_reminders'::regclass
      and tgname = 'set_updated_at_finance_reminders'
      and not tgisinternal
  ) then
    create trigger set_updated_at_finance_reminders
      before update on public.finance_reminders
      for each row execute function private.set_updated_at_finance_alerts();
  end if;
end;
$$;

-- ============================================================================
-- 5. TEMPLATE DE NOTIFICATION MÉTIER (#144)
-- Insertion conditionnelle : certaines bases de test RBAC n'appliquent pas la
-- migration notifications. Le code serveur échoue proprement si le template
-- n'existe pas, sans bloquer le suivi.
-- ============================================================================

do $$
begin
  if to_regclass('public.notification_templates') is not null then
    insert into public.notification_templates (
      code, name, description, category, subject_template, body_template,
      default_channels, default_priority, required_variables
    ) values (
      'finance.overdue.accountant',
      'Échéances financières dépassées',
      'Récapitulatif des obligations échues non soldées pour la Comptabilité.',
      'finance',
      'Relances financières à traiter',
      'Des obligations échues restent non soldées. Consultez le suivi des échéances pour le détail.',
      '{in_app}',
      'normal',
      '["period","count"]'::jsonb
    )
    on conflict (code) do update set
      name = excluded.name,
      description = excluded.description,
      category = excluded.category,
      subject_template = excluded.subject_template,
      body_template = excluded.body_template,
      default_channels = excluded.default_channels,
      default_priority = excluded.default_priority,
      required_variables = excluded.required_variables,
      updated_at = now();
  end if;
end
$$;


-- Atomically lock a reminder, send its notification and persist the resulting
-- notification ID in the same transaction. A replay after a lost HTTP response
-- observes the committed ID and never creates a second notification.
create or replace function public.send_finance_overdue_accountant_notification(
  p_reminder_id uuid,
  p_school_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reminder public.finance_reminders%rowtype;
  v_notification_id uuid;
  v_school_slug text;
  v_now timestamptz := now();
  v_attempts integer;
  v_error text;
begin
  select * into v_reminder
  from public.finance_reminders
  where id = p_reminder_id
    and school_id = p_school_id
  for update;

  if not found then
    raise exception 'finance reminder not found in school';
  end if;

  if v_reminder.recipient_type <> 'accountant' or v_reminder.recipient_user_id is null then
    raise exception 'accountant reminder recipient required';
  end if;

  if v_reminder.notification_id is not null then
    return jsonb_build_object(
      'sent', true,
      'notification_id', v_reminder.notification_id,
      'error_code', null
    );
  end if;

  if v_reminder.result not in ('pending', 'failed') then
    return jsonb_build_object('sent', false, 'notification_id', null, 'error_code', 'reminder_not_pending');
  end if;

  if v_reminder.next_attempt_at is not null and v_reminder.next_attempt_at > v_now then
    return jsonb_build_object('sent', false, 'notification_id', null, 'error_code', 'retry_not_due');
  end if;

  if v_reminder.attempts >= 5 then
    update public.finance_reminders
    set result = 'failed', next_attempt_at = null,
        error_code = 'tentatives_epuisees', updated_at = v_now
    where id = v_reminder.id;
    return jsonb_build_object('sent', false, 'notification_id', null, 'error_code', 'tentatives_epuisees');
  end if;

  if not exists (
    select 1
    from public.school_memberships m
    where m.school_id = p_school_id
      and m.user_id = v_reminder.recipient_user_id
      and m.status = 'active'
      and m.role = 'accountant'
  ) then
    update public.finance_reminders
    set result = 'cancelled', next_attempt_at = null,
        error_code = 'destinataire_hors_tenant', updated_at = v_now
    where id = v_reminder.id;
    return jsonb_build_object('sent', false, 'notification_id', null, 'error_code', 'destinataire_hors_tenant');
  end if;

  select slug into v_school_slug
  from public.schools
  where id = p_school_id;

  v_notification_id := public.send_notification(
    p_user_id := v_reminder.recipient_user_id,
    p_template_code := 'finance.overdue.accountant',
    p_data := jsonb_build_object(
      'period', coalesce(v_reminder.metadata ->> 'period', current_date::text),
      'count', coalesce(nullif(v_reminder.metadata ->> 'count', '')::integer, 0)::text
    ),
    p_channels := array['in_app']::public.notification_channel[],
    p_priority := 'normal'::public.notification_priority,
    p_school_id := p_school_id,
    p_action_url := '/' || coalesce(v_school_slug, '') || '/accounting',
    p_action_label := 'Voir le suivi des échéances',
    p_thread_id := null
  );

  v_attempts := v_reminder.attempts + 1;
  if v_notification_id is null then
    v_error := 'notification_non_creee';
    update public.finance_reminders
    set result = 'cancelled',
        attempts = v_attempts,
        last_attempt_at = v_now,
        next_attempt_at = null,
        error_code = v_error,
        updated_at = v_now
    where id = v_reminder.id;
    return jsonb_build_object('sent', false, 'notification_id', null, 'error_code', v_error);
  end if;

  update public.finance_reminders
  set result = 'sent',
      attempts = v_attempts,
      last_attempt_at = v_now,
      next_attempt_at = null,
      error_code = null,
      notification_id = v_notification_id,
      updated_at = v_now
  where id = v_reminder.id;

  return jsonb_build_object('sent', true, 'notification_id', v_notification_id, 'error_code', null);
end;
$$;

revoke all on function public.send_finance_overdue_accountant_notification(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.send_finance_overdue_accountant_notification(uuid, uuid)
  to service_role;

commit;
