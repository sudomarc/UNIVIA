-- Permanent student matricules and revocable opaque QR tokens.
-- Existing students remain matricule=NULL until a separately approved backfill.
begin;

alter table public.students
  add column if not exists matricule text;

comment on column public.students.matricule is
  'Permanent school-scoped student identifier. Existing rows may remain NULL pending an approved backfill.';

create table if not exists public.student_matricule_counters (
  school_id uuid primary key references public.schools(id) on delete restrict,
  next_value bigint not null default 1 check (next_value > 0),
  updated_at timestamptz not null default now()
);

alter table public.student_matricule_counters enable row level security;
revoke all on public.student_matricule_counters from public, anon, authenticated;

create table if not exists public.student_qr_token_history (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid not null,
  token_hash text not null,
  revoked_at timestamptz not null default now(),
  revoked_by uuid,
  reason text not null default 'rotated',
  constraint student_qr_token_history_hash_format check (token_hash ~ '^[0-9a-f]{32}$'),
  constraint student_qr_token_history_school_hash_unique unique (school_id, token_hash)
);

create index if not exists student_qr_token_history_student_idx
  on public.student_qr_token_history (school_id, student_id, revoked_at desc);

alter table public.student_qr_token_history enable row level security;
revoke all on public.student_qr_token_history from public, anon, authenticated;

create unique index if not exists students_school_matricule_unique
  on public.students (school_id, matricule)
  where matricule is not null;

create or replace function private.assign_student_identifiers()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_number bigint;
begin
  if tg_op = 'INSERT' then
    if new.school_id is null then
      raise exception 'student school_id is required' using errcode = '23502';
    end if;

    if new.matricule is not null then
      raise exception 'student matricule is server-assigned and immutable' using errcode = '22023';
    end if;

    insert into public.student_matricule_counters (school_id, next_value)
    values (new.school_id, 2)
    on conflict (school_id) do update
      set next_value = public.student_matricule_counters.next_value + 1,
          updated_at = now()
    returning next_value - 1 into v_number;

    new.matricule := 'UNV-' || lpad(v_number::text, greatest(6, length(v_number::text)), '0');
    -- Never trust a client-supplied QR value. Keep the token opaque and distinct
    -- from the human-readable matricule.
    new.code_qr := 'UV-' || upper(replace(gen_random_uuid()::text, '-', ''));
    return new;
  end if;

  if new.matricule is distinct from old.matricule then
    raise exception 'student matricule is permanent and cannot be changed' using errcode = '22023';
  end if;

  if new.code_qr is distinct from old.code_qr then
    if old.code_qr is not null then
      insert into public.student_qr_token_history (
        school_id, student_id, token_hash, revoked_by, reason
      ) values (
        old.school_id,
        old.id,
        md5(old.code_qr),
        auth.uid(),
        'rotated'
      )
      on conflict (school_id, token_hash) do nothing;
    end if;

    -- Ignore the proposed value: rotation always issues a fresh server-side token.
    new.code_qr := 'UV-' || upper(replace(gen_random_uuid()::text, '-', ''));
  end if;

  return new;
end;
$$;

revoke all on function private.assign_student_identifiers() from public, anon, authenticated;

drop trigger if exists students_assign_identifiers on public.students;
create trigger students_assign_identifiers
before insert or update on public.students
for each row execute function private.assign_student_identifiers();

commit;
