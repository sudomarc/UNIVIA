-- Notifications support tenant-aware et templates vérifiables.
begin;

insert into public.notification_templates (
  code, name, description, category, subject_template, body_template,
  default_channels, default_priority, required_variables
) values
  (
    'support.ticket.created',
    'Demande support créée',
    'Une demande support a été enregistrée pour l’établissement.',
    'communication',
    'Demande support {reference}',
    'Votre demande support {reference} a été enregistrée. Statut: {status}.',
    '{in_app}',
    'normal',
    '["reference","status"]'::jsonb
  ),
  (
    'support.ticket.status_changed',
    'Statut ticket support modifié',
    'Le cycle de vie d’une demande support a changé.',
    'communication',
    'Ticket {reference}: {status}',
    'La demande support {reference} est passée de {from_status} à {to_status}.',
    '{in_app}',
    'normal',
    '["reference","status","from_status","to_status"]'::jsonb
  ),
  (
    'support.incident.created',
    'Incident support déclaré',
    'Un incident a été déclaré dans l’établissement.',
    'security',
    'Incident {reference}',
    'L’incident {reference} a été déclaré. Sévérité: {severity}.',
    '{in_app}',
    'high',
    '["reference","severity"]'::jsonb
  ),
  (
    'support.incident.status_changed',
    'Statut incident modifié',
    'Le cycle de vie d’un incident a changé.',
    'security',
    'Incident {reference}: {status}',
    'L’incident {reference} est passé de {from_status} à {to_status}.',
    '{in_app}',
    'high',
    '["reference","status","from_status","to_status"]'::jsonb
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
  v_channel public.notification_channel;
begin
  if p_school_id is null then
    raise exception 'school_id is required';
  end if;

  if not exists (
    select 1
    from public.school_memberships m
    where m.school_id = p_school_id
      and m.user_id = p_user_id
      and m.status = 'active'
  ) then
    raise exception 'notification recipient is outside school';
  end if;

  select * into v_template
  from public.notification_templates
  where code = p_template_code
    and is_active = true;

  if not found then
    raise exception 'Template not found: %', p_template_code;
  end if;

  select * into v_prefs
  from public.user_notification_preferences
  where user_id = p_user_id;

  if not found then
    v_prefs.in_app_enabled := true;
    v_prefs.email_enabled := true;
    v_prefs.push_enabled := false;
    v_prefs.sms_enabled := false;
  end if;

  foreach v_channel in array p_channels loop
    continue when v_channel = 'in_app' and not v_prefs.in_app_enabled;
    continue when v_channel = 'email' and not v_prefs.email_enabled;
    continue when v_channel = 'push' and not v_prefs.push_enabled;
    continue when v_channel = 'sms' and not v_prefs.sms_enabled;

    insert into public.user_notifications (
      user_id, school_id, template_code, title, body,
      channel, priority, status, data,
      action_url, action_label, thread_id
    ) values (
      p_user_id,
      p_school_id,
      p_template_code,
      coalesce(v_template.subject_template, v_template.code),
      v_template.body_template,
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
  uuid, text, jsonb, notification_channel[],
  notification_priority, uuid, text, text, uuid
) from public, anon, authenticated;

grant execute on function public.send_notification(
  uuid, text, jsonb, notification_channel[],
  notification_priority, uuid, text, text, uuid
) to service_role;

commit;
