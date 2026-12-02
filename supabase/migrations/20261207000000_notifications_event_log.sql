-- UNIVIA — Centre de notifications et journal d'événements (Issue #221)
-- Additive migration: préserve les tables existantes.
-- À exécuter après 20261129003920_20261128235000_school_roles_storage.sql.

begin;

-- 1. TYPES D'ÉVÉNEMENTS / CANAUX DE NOTIFICATION
create type notification_channel as enum ('in_app', 'email', 'push', 'sms');
create type notification_priority as enum ('low', 'normal', 'high', 'urgent');
create type event_category as enum (
  'academic', 'finance', 'admin', 'security', 'system', 'communication',
  'attendance', 'payment', 'enrollment', 'schedule', 'grade', 'document'
);

-- 2. TEMPLATES DE NOTIFICATION
create table if not exists public.notification_templates (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*)*
  name text not null,
  description text,
  category event_category not null,
  -- Template pour différents canaux
  subject_template text,
  body_template text not null, -- Markdown ou texte simple
  email_subject_template text,
  email_body_template text,
  push_title_template text,
  push_body_template text,
  -- Variables requises (pour validation)
  required_variables jsonb not null default '[]'::jsonb,
  -- Canaux par défaut
  default_channels notification_channel[] not null default '{in_app}',
  -- Priorité par défaut
  default_priority notification_priority not null default 'normal',
  -- Actif
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. NOTIFICATIONS UTILISATEUR
create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  -- Destinataire
  user_id uuid not null references auth.users(id) on delete cascade,
  school_id uuid references public.schools(id) on delete cascade,
  -- Contenu
  template_code text references public.notification_templates(code) on delete set null,
  title text not null,
  body text not null,
  -- Canal et statut
  channel notification_channel not null default 'in_app',
  priority notification_priority not null default 'normal',
  status text not null default 'pending'
    check (status in ('pending', 'sent', 'delivered', 'read', 'failed', 'archived')),
  -- Données contextuelles pour le template
  data jsonb not null default '{}'::jsonb,
  -- Liens d'action
  action_url text,
  action_label text,
  -- Métadonnées d'envoi
  sent_at timestamptz,
  delivered_at timestamptz,
  read_at timestamptz,
  failed_at timestamptz,
  failure_reason text,
  -- Grouper les notifications liées
  thread_id uuid,
  -- ID externe (ex: provider push)
  external_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. PRÉFÉRENCES DE NOTIFICATION PAR UTILISATEUR
create table if not exists public.user_notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  school_id uuid references public.schools(id) on delete cascade,
  -- Canaux activés
  in_app_enabled boolean not null default true,
  email_enabled boolean not null default true,
  push_enabled boolean not null default false,
  sms_enabled boolean not null default false,
  -- Préférences par catégorie
  category_preferences jsonb not null default '{}'::jsonb,
  -- Heures de silence (format HH:mm, timezone utilisateur)
  quiet_hours_start time,
  quiet_hours_end time,
  -- Fréquence digest email
  digest_frequency text check (digest_frequency in ('none', 'daily', 'weekly')) default 'none',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5. JOURNAL D'ÉVÉNEMENTS SYSTÈME (Event Log)
create table if not exists public.system_event_log (
  id uuid primary key default gen_random_uuid(),
  -- Contexte
  event_type text not null,
  category event_category not null,
  severity text not null check (severity in ('debug', 'info', 'warning', 'error', 'critical')),
  -- Acteurs
  actor_type text not null check (actor_type in ('user', 'system', 'service', 'webhook', 'scheduled')),
  actor_id uuid, -- user_id ou service name
  school_id uuid references public.schools(id) on delete set null,
  -- Contenu
  message text not null,
  details jsonb not null default '{}'::jsonb,
  -- Traçabilité
  correlation_id uuid, -- pour lier événements liés
  causation_id uuid, -- événement déclencheur
  -- Métadonnées techniques
  ip_address inet,
  user_agent text,
  request_id uuid,
  -- Timing
  occurred_at timestamptz not null default now(),
  recorded_at timestamptz not null default now()
);

-- 6. ABONNEMENTS WEBHOOK (pour intégrations externes)
create table if not exists public.webhook_subscriptions (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  url text not null,
  secret text not null, -- HMAC secret
  events text[] not null default '{}', -- ex: ['payment.created', 'attendance.recorded']
  is_active boolean not null default true,
  -- Retry policy
  max_retries smallint not null default 3,
  retry_backoff_seconds smallint not null default 60,
  -- Stats
  last_triggered_at timestamptz,
  last_success_at timestamptz,
  last_failure_at timestamptz,
  failure_count smallint not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 7. LIVRAISONS WEBHOOK (audit)
create table if not exists public.webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.webhook_subscriptions(id) on delete cascade,
  event_type text not null,
  payload jsonb not null,
  response_status smallint,
  response_body text,
  attempt smallint not null default 1,
  succeeded boolean not null default false,
  error_message text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

-- INDEX
create index if not exists user_notifications_user_idx on public.user_notifications (user_id);
create index if not exists user_notifications_status_idx on public.user_notifications (status);
create index if not exists user_notifications_thread_idx on public.user_notifications (thread_id);
create index if not exists user_notifications_created_idx on public.user_notifications (created_at desc);
create index if not exists user_notif_prefs_user_idx on public.user_notification_preferences (user_id);
create index if not exists system_event_log_category_idx on public.system_event_log (category);
create index if not exists system_event_log_severity_idx on public.system_event_log (severity);
create index if not exists system_event_log_school_idx on public.system_event_log (school_id);
create index if not exists system_event_log_occurred_idx on public.system_event_log (occurred_at desc);
create index if not exists system_event_log_correlation_idx on public.system_event_log (correlation_id);
create index if not exists webhook_subscriptions_school_idx on public.webhook_subscriptions (school_id);
create index if not exists webhook_deliveries_subscription_idx on public.webhook_deliveries (subscription_id);

-- RLS
alter table public.notification_templates enable row level security;
alter table public.user_notifications enable row level security;
alter table public.user_notification_preferences enable row level security;
alter table public.system_event_log enable row level security;
alter table public.webhook_subscriptions enable row level security;
alter table public.webhook_deliveries enable row level security;

revoke all on public.notification_templates, public.user_notifications,
  public.user_notification_preferences, public.system_event_log,
  public.webhook_subscriptions, public.webhook_deliveries
from anon, authenticated;

grant select on public.notification_templates to authenticated;
grant select on public.user_notifications to authenticated;
grant update (status, read_at) on public.user_notifications to authenticated;
grant select, insert, update on public.user_notification_preferences to authenticated;
grant select on public.system_event_log to authenticated;
grant select, insert, update on public.webhook_subscriptions to authenticated;
grant select on public.webhook_deliveries to authenticated;

grant all on public.notification_templates, public.user_notifications,
  public.user_notification_preferences, public.system_event_log,
  public.webhook_subscriptions, public.webhook_deliveries
to service_role;

-- Templates: lecture pour tous, écriture DEV/platform
create policy "all read active templates" on public.notification_templates
  for select to authenticated
  using (is_active = true);

create policy "platform manage templates" on public.notification_templates
  for all to authenticated
  using (
    exists (
      select 1 from public.app_user_roles r
      where r.user_id = auth.uid() and r.role = 'dev'
    )
  );

-- Notifications: utilisateur ne voit que les siennes
create policy "users read own notifications" on public.user_notifications
  for select to authenticated
  using (user_id = auth.uid());

create policy "users update own notifications" on public.user_notifications
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and status in ('read', 'archived'));

-- Préférences: utilisateur gère les siennes
create policy "users manage own preferences" on public.user_notification_preferences
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Event log: lecture pour admin/DEV, écriture système
create policy "school admin read event log" on public.system_event_log
  for select to authenticated
  using (
    exists (
      select 1 from public.school_memberships m
      where m.school_id = system_event_log.school_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role in ('director', 'admin')
    )
    or exists (
      select 1 from public.app_user_roles r
      where r.user_id = auth.uid() and r.role = 'dev'
    )
  );

-- Webhook subscriptions: admin école
create policy "school admin manage webhooks" on public.webhook_subscriptions
  for all to authenticated
  using (
    exists (
      select 1 from public.school_memberships m
      where m.school_id = webhook_subscriptions.school_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role in ('director', 'admin')
    )
  )
  with check (
    exists (
      select 1 from public.school_memberships m
      where m.school_id = webhook_subscriptions.school_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role in ('director', 'admin')
    )
  );

-- Webhook deliveries: lecture admin
create policy "school admin read webhook deliveries" on public.webhook_deliveries
  for select to authenticated
  using (
    exists (
      select 1 from public.school_memberships m
      join public.webhook_subscriptions ws on ws.id = webhook_deliveries.subscription_id
      where m.school_id = ws.school_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role in ('director', 'admin')
    )
  );

-- TRIGGERS updated_at
create or replace function private.set_updated_at_notification_templates()
returns trigger language plpgsql security definer set search_path = '' as $$
begin new.updated_at = now(); return new; end; $$;
create trigger set_updated_at_notification_templates
  before update on public.notification_templates for each row execute function private.set_updated_at_notification_templates();

create or replace function private.set_updated_at_user_notification_preferences()
returns trigger language plpgsql security definer set search_path = '' as $$
begin new.updated_at = now(); return new; end; $$;
create trigger set_updated_at_user_notification_preferences
  before update on public.user_notification_preferences for each row execute function private.set_updated_at_user_notification_preferences();

create or replace function private.set_updated_at_webhook_subscriptions()
returns trigger language plpgsql security definer set search_path = '' as $$
begin new.updated_at = now(); return new; end; $$;
create trigger set_updated_at_webhook_subscriptions
  before update on public.webhook_subscriptions for each row execute function private.set_updated_at_webhook_subscriptions();

-- FONCTION RPC: Envoyer notification (appelable depuis server code)
create or replace function public.send_notification(
  p_user_id uuid,
  p_template_code text,
  p_data jsonb default '{}'::jsonb,
  p_channels notification_channel[] default '{in_app}',
  p_priority notification_priority default 'normal',
  p_school_id uuid default null,
  p_action_url text default null,
  p_action_label text default null,
  p_thread_id uuid default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_template public.notification_templates%rowtype;
  v_prefs public.user_notification_preferences%rowtype;
  v_notification_id uuid;
  v_channel notification_channel;
  v_notification public.user_notifications%rowtype;
begin
  if p_school_id is null then
    raise exception 'school_id is required';
  end if;

  if not exists (
    select 1 from public.school_memberships m
    where m.school_id = p_school_id
      and m.user_id = p_user_id
      and m.status = 'active'
  ) then
    raise exception 'notification recipient is outside school';
  end if;

  -- Récupérer template
  select * into v_template
  from public.notification_templates
  where code = p_template_code and is_active = true;

  if not found then
    raise exception 'Template not found: %', p_template_code;
  end if;

  -- Récupérer préférences utilisateur
  select * into v_prefs
  from public.user_notification_preferences
  where user_id = p_user_id;

  -- Canal par défaut si pas de préférences
  if not found then
    v_prefs.in_app_enabled := true;
    v_prefs.email_enabled := true;
    v_prefs.push_enabled := false;
    v_prefs.sms_enabled := false;
  end if;

  -- Pour chaque canal demandé
  foreach v_channel in array p_channels loop
    -- Vérifier préférence utilisateur
    continue when v_channel = 'in_app' and not v_prefs.in_app_enabled;
    continue when v_channel = 'email' and not v_prefs.email_enabled;
    continue when v_channel = 'push' and not v_prefs.push_enabled;
    continue when v_channel = 'sms' and not v_prefs.sms_enabled;

    -- Vérifier heures de silence (simplifié)
    -- TODO: Implémenter vérification timezone

    -- Créer notification
    insert into public.user_notifications (
      user_id, school_id, template_code, title, body,
      channel, priority, status, data,
      action_url, action_label, thread_id
    ) values (
      p_user_id,
      p_school_id,
      p_template_code,
      -- Remplacer variables simples dans title/body
      replace(v_template.subject_template ?? p_template_code, '{user}', coalesce(auth.uid()::text, p_user_id::text)),
      replace(v_template.body_template ?? '', '{user}', coalesce(auth.uid()::text, p_user_id::text)),
      v_channel,
      p_priority,
      'pending',
      p_data,
      p_action_url,
      p_action_label,
      p_thread_id
    ) returning id into v_notification_id;
  end loop;

  return v_notification_id;
end;
$$;

revoke all on function public.send_notification(
  uuid, text, jsonb, notification_channel[], notification_priority, uuid, text, text, uuid
) from public, anon, authenticated;
grant execute on function public.send_notification(
  uuid, text, jsonb, notification_channel[], notification_priority, uuid, text, text, uuid
) to service_role;

-- FONCTION: Logger événement système
create or replace function public.log_system_event(
  p_event_type text,
  p_category event_category,
  p_severity text default 'info',
  p_actor_id uuid default null,
  p_actor_type text default 'system',
  p_school_id uuid default null,
  p_message text,
  p_details jsonb default '{}'::jsonb,
  p_correlation_id uuid default null,
  p_causation_id uuid default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid;
begin
  insert into public.system_event_log (
    event_type, category, severity,
    actor_id, actor_type, school_id,
    message, details,
    correlation_id, causation_id
  ) values (
    p_event_type, p_category, p_severity,
    p_actor_id, p_actor_type, p_school_id,
    p_message, p_details,
    p_correlation_id, p_causation_id
  ) returning id into v_event_id;

  return v_event_id;
end;
$$;

revoke all on function public.log_system_event(
  text, event_category, text, uuid, text, uuid, text, jsonb, uuid, uuid
) from public, anon, authenticated;
grant execute on function public.log_system_event(
  text, event_category, text, uuid, text, uuid, text, jsonb, uuid, uuid
) to service_role;

-- Templates par défaut
insert into public.notification_templates (code, name, description, category, subject_template, body_template, default_channels, default_priority, required_variables) values
  ('attendance.recorded', 'Présence enregistrée', 'Confirmation de pointage élève', 'attendance',
   'Présence: {student} - {course}',
   'La présence de **{student}** a été confirmée pour le cours **{course}** à {time}.',
   '{in_app}', 'normal', '["student", "course", "time"]'::jsonb),
  ('payment.received', 'Paiement reçu', 'Confirmation de paiement frais', 'finance',
   'Paiement reçu: {amount} GNF',
   'Un paiement de **{amount} GNF** a été enregistré pour **{student}** ({fee}).',
   '{in_app,email}', 'normal', '["student", "fee", "amount"]'::jsonb),
  ('payment.overdue', 'Paiement en retard', 'Rappel paiement échu', 'finance',
   'Rappel: paiement en retard - {amount} GNF',
   'Le paiement de **{amount} GNF** pour **{student}** ({fee}) était dû le {due_date}. Merci de régulariser.',
   '{in_app,email}', 'high', '["student", "fee", "amount", "due_date"]'::jsonb),
  ('schedule.changed', 'Emploi du temps modifié', 'Changement horaire cours', 'schedule',
   'Changement: {course} - {date}',
   'Le cours **{course}** a été modifié: {changes}. Nova date/heure: {new_time}.',
   '{in_app,push}', 'normal', '["course", "date", "changes", "new_time"]'::jsonb),
  ('grade.published', 'Note publiée', 'Nouvelle note disponible', 'grade',
   'Note publiée: {course} - {grade}',
   'La note **{grade}** a été publiée pour **{student}** dans **{course}**.',
   '{in_app,email}', 'normal', '["student", "course", "grade"]'::jsonb),
  ('document.requested', 'Document demandé', 'Pièce demandée pour inscription', 'admin',
   'Document requis: {document}',
   'Le document **{document}** est requis pour compléter le dossier de **{student}**.',
   '{in_app,email}', 'normal', '["student", "document"]'::jsonb),
  ('system.maintenance', 'Maintenance programmée', 'Notification maintenance', 'system',
   'Maintenance: {date} - {duration}',
   'Une maintenance est programmée le {date} de {start} à {end}. Le service sera indisponible.',
   '{in_app,email}', 'high', '["date", "start", "end", "duration"]'::jsonb)
on conflict (code) do nothing;

commit;),
  name text not null,
  description text,
  category event_category not null,
  -- Template pour différents canaux
  subject_template text,
  body_template text not null, -- Markdown ou texte simple
  email_subject_template text,
  email_body_template text,
  push_title_template text,
  push_body_template text,
  -- Variables requises (pour validation)
  required_variables jsonb not null default '[]'::jsonb,
  -- Canaux par défaut
  default_channels notification_channel[] not null default '{in_app}',
  -- Priorité par défaut
  default_priority notification_priority not null default 'normal',
  -- Actif
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. NOTIFICATIONS UTILISATEUR
create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  -- Destinataire
  user_id uuid not null references auth.users(id) on delete cascade,
  school_id uuid references public.schools(id) on delete cascade,
  -- Contenu
  template_code text references public.notification_templates(code) on delete set null,
  title text not null,
  body text not null,
  -- Canal et statut
  channel notification_channel not null default 'in_app',
  priority notification_priority not null default 'normal',
  status text not null default 'pending'
    check (status in ('pending', 'sent', 'delivered', 'read', 'failed', 'archived')),
  -- Données contextuelles pour le template
  data jsonb not null default '{}'::jsonb,
  -- Liens d'action
  action_url text,
  action_label text,
  -- Métadonnées d'envoi
  sent_at timestamptz,
  delivered_at timestamptz,
  read_at timestamptz,
  failed_at timestamptz,
  failure_reason text,
  -- Grouper les notifications liées
  thread_id uuid,
  -- ID externe (ex: provider push)
  external_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. PRÉFÉRENCES DE NOTIFICATION PAR UTILISATEUR
create table if not exists public.user_notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  school_id uuid references public.schools(id) on delete cascade,
  -- Canaux activés
  in_app_enabled boolean not null default true,
  email_enabled boolean not null default true,
  push_enabled boolean not null default false,
  sms_enabled boolean not null default false,
  -- Préférences par catégorie
  category_preferences jsonb not null default '{}'::jsonb,
  -- Heures de silence (format HH:mm, timezone utilisateur)
  quiet_hours_start time,
  quiet_hours_end time,
  -- Fréquence digest email
  digest_frequency text check (digest_frequency in ('none', 'daily', 'weekly')) default 'none',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5. JOURNAL D'ÉVÉNEMENTS SYSTÈME (Event Log)
create table if not exists public.system_event_log (
  id uuid primary key default gen_random_uuid(),
  -- Contexte
  event_type text not null,
  category event_category not null,
  severity text not null check (severity in ('debug', 'info', 'warning', 'error', 'critical')),
  -- Acteurs
  actor_type text not null check (actor_type in ('user', 'system', 'service', 'webhook', 'scheduled')),
  actor_id uuid, -- user_id ou service name
  school_id uuid references public.schools(id) on delete set null,
  -- Contenu
  message text not null,
  details jsonb not null default '{}'::jsonb,
  -- Traçabilité
  correlation_id uuid, -- pour lier événements liés
  causation_id uuid, -- événement déclencheur
  -- Métadonnées techniques
  ip_address inet,
  user_agent text,
  request_id uuid,
  -- Timing
  occurred_at timestamptz not null default now(),
  recorded_at timestamptz not null default now()
);

-- 6. ABONNEMENTS WEBHOOK (pour intégrations externes)
create table if not exists public.webhook_subscriptions (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  url text not null,
  secret text not null, -- HMAC secret
  events text[] not null default '{}', -- ex: ['payment.created', 'attendance.recorded']
  is_active boolean not null default true,
  -- Retry policy
  max_retries smallint not null default 3,
  retry_backoff_seconds smallint not null default 60,
  -- Stats
  last_triggered_at timestamptz,
  last_success_at timestamptz,
  last_failure_at timestamptz,
  failure_count smallint not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 7. LIVRAISONS WEBHOOK (audit)
create table if not exists public.webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.webhook_subscriptions(id) on delete cascade,
  event_type text not null,
  payload jsonb not null,
  response_status smallint,
  response_body text,
  attempt smallint not null default 1,
  succeeded boolean not null default false,
  error_message text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

-- INDEX
create index if not exists user_notifications_user_idx on public.user_notifications (user_id);
create index if not exists user_notifications_status_idx on public.user_notifications (status);
create index if not exists user_notifications_thread_idx on public.user_notifications (thread_id);
create index if not exists user_notifications_created_idx on public.user_notifications (created_at desc);
create index if not exists user_notif_prefs_user_idx on public.user_notification_preferences (user_id);
create index if not exists system_event_log_category_idx on public.system_event_log (category);
create index if not exists system_event_log_severity_idx on public.system_event_log (severity);
create index if not exists system_event_log_school_idx on public.system_event_log (school_id);
create index if not exists system_event_log_occurred_idx on public.system_event_log (occurred_at desc);
create index if not exists system_event_log_correlation_idx on public.system_event_log (correlation_id);
create index if not exists webhook_subscriptions_school_idx on public.webhook_subscriptions (school_id);
create index if not exists webhook_deliveries_subscription_idx on public.webhook_deliveries (subscription_id);

-- RLS
alter table public.notification_templates enable row level security;
alter table public.user_notifications enable row level security;
alter table public.user_notification_preferences enable row level security;
alter table public.system_event_log enable row level security;
alter table public.webhook_subscriptions enable row level security;
alter table public.webhook_deliveries enable row level security;

revoke all on public.notification_templates, public.user_notifications,
  public.user_notification_preferences, public.system_event_log,
  public.webhook_subscriptions, public.webhook_deliveries
from anon, authenticated;

grant select on public.notification_templates to authenticated;
grant select on public.user_notifications to authenticated;
grant update (status, read_at) on public.user_notifications to authenticated;
grant select, insert, update on public.user_notification_preferences to authenticated;
grant select on public.system_event_log to authenticated;
grant select, insert, update on public.webhook_subscriptions to authenticated;
grant select on public.webhook_deliveries to authenticated;

grant all on public.notification_templates, public.user_notifications,
  public.user_notification_preferences, public.system_event_log,
  public.webhook_subscriptions, public.webhook_deliveries
to service_role;

-- Templates: lecture pour tous, écriture DEV/platform
create policy "all read active templates" on public.notification_templates
  for select to authenticated
  using (is_active = true);

create policy "platform manage templates" on public.notification_templates
  for all to authenticated
  using (
    exists (
      select 1 from public.app_user_roles r
      where r.user_id = auth.uid() and r.role = 'dev'
    )
  );

-- Notifications: utilisateur ne voit que les siennes
create policy "users read own notifications" on public.user_notifications
  for select to authenticated
  using (user_id = auth.uid());

create policy "users update own notifications" on public.user_notifications
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and status in ('read', 'archived'));

-- Préférences: utilisateur gère les siennes
create policy "users manage own preferences" on public.user_notification_preferences
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Event log: lecture pour admin/DEV, écriture système
create policy "school admin read event log" on public.system_event_log
  for select to authenticated
  using (
    exists (
      select 1 from public.school_memberships m
      where m.school_id = system_event_log.school_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role in ('director', 'admin')
    )
    or exists (
      select 1 from public.app_user_roles r
      where r.user_id = auth.uid() and r.role = 'dev'
    )
  );

-- Webhook subscriptions: admin école
create policy "school admin manage webhooks" on public.webhook_subscriptions
  for all to authenticated
  using (
    exists (
      select 1 from public.school_memberships m
      where m.school_id = webhook_subscriptions.school_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role in ('director', 'admin')
    )
  )
  with check (
    exists (
      select 1 from public.school_memberships m
      where m.school_id = webhook_subscriptions.school_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role in ('director', 'admin')
    )
  );

-- Webhook deliveries: lecture admin
create policy "school admin read webhook deliveries" on public.webhook_deliveries
  for select to authenticated
  using (
    exists (
      select 1 from public.school_memberships m
      join public.webhook_subscriptions ws on ws.id = webhook_deliveries.subscription_id
      where m.school_id = ws.school_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role in ('director', 'admin')
    )
  );

-- TRIGGERS updated_at
create or replace function private.set_updated_at_notification_templates()
returns trigger language plpgsql security definer set search_path = '' as $$
begin new.updated_at = now(); return new; end; $$;
create trigger set_updated_at_notification_templates
  before update on public.notification_templates for each row execute function private.set_updated_at_notification_templates();

create or replace function private.set_updated_at_user_notification_preferences()
returns trigger language plpgsql security definer set search_path = '' as $$
begin new.updated_at = now(); return new; end; $$;
create trigger set_updated_at_user_notification_preferences
  before update on public.user_notification_preferences for each row execute function private.set_updated_at_user_notification_preferences();

create or replace function private.set_updated_at_webhook_subscriptions()
returns trigger language plpgsql security definer set search_path = '' as $$
begin new.updated_at = now(); return new; end; $$;
create trigger set_updated_at_webhook_subscriptions
  before update on public.webhook_subscriptions for each row execute function private.set_updated_at_webhook_subscriptions();

-- FONCTION RPC: Envoyer notification (appelable depuis server code)
create or replace function public.send_notification(
  p_user_id uuid,
  p_template_code text,
  p_data jsonb default '{}'::jsonb,
  p_channels notification_channel[] default '{in_app}',
  p_priority notification_priority default 'normal',
  p_school_id uuid default null,
  p_action_url text default null,
  p_action_label text default null,
  p_thread_id uuid default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_template public.notification_templates%rowtype;
  v_prefs public.user_notification_preferences%rowtype;
  v_notification_id uuid;
  v_channel notification_channel;
  v_notification public.user_notifications%rowtype;
begin
  if p_school_id is null then
    raise exception 'school_id is required';
  end if;

  if not exists (
    select 1 from public.school_memberships m
    where m.school_id = p_school_id
      and m.user_id = p_user_id
      and m.status = 'active'
  ) then
    raise exception 'notification recipient is outside school';
  end if;

  -- Récupérer template
  select * into v_template
  from public.notification_templates
  where code = p_template_code and is_active = true;

  if not found then
    raise exception 'Template not found: %', p_template_code;
  end if;

  -- Récupérer préférences utilisateur
  select * into v_prefs
  from public.user_notification_preferences
  where user_id = p_user_id;

  -- Canal par défaut si pas de préférences
  if not found then
    v_prefs.in_app_enabled := true;
    v_prefs.email_enabled := true;
    v_prefs.push_enabled := false;
    v_prefs.sms_enabled := false;
  end if;

  -- Pour chaque canal demandé
  foreach v_channel in array p_channels loop
    -- Vérifier préférence utilisateur
    continue when v_channel = 'in_app' and not v_prefs.in_app_enabled;
    continue when v_channel = 'email' and not v_prefs.email_enabled;
    continue when v_channel = 'push' and not v_prefs.push_enabled;
    continue when v_channel = 'sms' and not v_prefs.sms_enabled;

    -- Vérifier heures de silence (simplifié)
    -- TODO: Implémenter vérification timezone

    -- Créer notification
    insert into public.user_notifications (
      user_id, school_id, template_code, title, body,
      channel, priority, status, data,
      action_url, action_label, thread_id
    ) values (
      p_user_id,
      p_school_id,
      p_template_code,
      -- Remplacer variables simples dans title/body
      replace(v_template.subject_template ?? p_template_code, '{user}', coalesce(auth.uid()::text, p_user_id::text)),
      replace(v_template.body_template ?? '', '{user}', coalesce(auth.uid()::text, p_user_id::text)),
      v_channel,
      p_priority,
      'pending',
      p_data,
      p_action_url,
      p_action_label,
      p_thread_id
    ) returning id into v_notification_id;
  end loop;

  return v_notification_id;
end;
$$;

revoke all on function public.send_notification(
  uuid, text, jsonb, notification_channel[], notification_priority, uuid, text, text, uuid
) from public, anon, authenticated;
grant execute on function public.send_notification(
  uuid, text, jsonb, notification_channel[], notification_priority, uuid, text, text, uuid
) to service_role;

-- FONCTION: Logger événement système
create or replace function public.log_system_event(
  p_event_type text,
  p_category event_category,
  p_severity text default 'info',
  p_actor_id uuid default null,
  p_actor_type text default 'system',
  p_school_id uuid default null,
  p_message text,
  p_details jsonb default '{}'::jsonb,
  p_correlation_id uuid default null,
  p_causation_id uuid default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid;
begin
  insert into public.system_event_log (
    event_type, category, severity,
    actor_id, actor_type, school_id,
    message, details,
    correlation_id, causation_id
  ) values (
    p_event_type, p_category, p_severity,
    p_actor_id, p_actor_type, p_school_id,
    p_message, p_details,
    p_correlation_id, p_causation_id
  ) returning id into v_event_id;

  return v_event_id;
end;
$$;

revoke all on function public.log_system_event(
  text, event_category, text, uuid, text, uuid, text, jsonb, uuid, uuid
) from public, anon, authenticated;
grant execute on function public.log_system_event(
  text, event_category, text, uuid, text, uuid, text, jsonb, uuid, uuid
) to service_role;

-- Templates par défaut
insert into public.notification_templates (code, name, description, category, subject_template, body_template, default_channels, default_priority, required_variables) values
  ('attendance.recorded', 'Présence enregistrée', 'Confirmation de pointage élève', 'attendance',
   'Présence: {student} - {course}',
   'La présence de **{student}** a été confirmée pour le cours **{course}** à {time}.',
   '{in_app}', 'normal', '["student", "course", "time"]'::jsonb),
  ('payment.received', 'Paiement reçu', 'Confirmation de paiement frais', 'finance',
   'Paiement reçu: {amount} GNF',
   'Un paiement de **{amount} GNF** a été enregistré pour **{student}** ({fee}).',
   '{in_app,email}', 'normal', '["student", "fee", "amount"]'::jsonb),
  ('payment.overdue', 'Paiement en retard', 'Rappel paiement échu', 'finance',
   'Rappel: paiement en retard - {amount} GNF',
   'Le paiement de **{amount} GNF** pour **{student}** ({fee}) était dû le {due_date}. Merci de régulariser.',
   '{in_app,email}', 'high', '["student", "fee", "amount", "due_date"]'::jsonb),
  ('schedule.changed', 'Emploi du temps modifié', 'Changement horaire cours', 'schedule',
   'Changement: {course} - {date}',
   'Le cours **{course}** a été modifié: {changes}. Nova date/heure: {new_time}.',
   '{in_app,push}', 'normal', '["course", "date", "changes", "new_time"]'::jsonb),
  ('grade.published', 'Note publiée', 'Nouvelle note disponible', 'grade',
   'Note publiée: {course} - {grade}',
   'La note **{grade}** a été publiée pour **{student}** dans **{course}**.',
   '{in_app,email}', 'normal', '["student", "course", "grade"]'::jsonb),
  ('document.requested', 'Document demandé', 'Pièce demandée pour inscription', 'admin',
   'Document requis: {document}',
   'Le document **{document}** est requis pour compléter le dossier de **{student}**.',
   '{in_app,email}', 'normal', '["student", "document"]'::jsonb),
  ('system.maintenance', 'Maintenance programmée', 'Notification maintenance', 'system',
   'Maintenance: {date} - {duration}',
   'Une maintenance est programmée le {date} de {start} à {end}. Le service sera indisponible.',
   '{in_app,email}', 'high', '["date", "start", "end", "duration"]'::jsonb)
on conflict (code) do nothing;

commit;