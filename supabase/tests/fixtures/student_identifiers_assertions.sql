-- Exercise the INSERT trigger under the same database role used by authenticated API requests.
set role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000001', false);
insert into public.students (id, school_id, nom, code_qr)
values (
  '20000000-0000-0000-0000-000000000002',
  '10000000-0000-0000-0000-000000000001',
  'Student One',
  'CLIENT-SPOOFED-QR'
);
reset role;

-- Assertions for permanent matricules and revocable QR tokens; synthetic data only.
do $$
declare
  v_first public.students%rowtype;
  v_second public.students%rowtype;
  v_other_school public.students%rowtype;
  v_old_qr text;
  v_new_qr text;
  v_count bigint;
begin
  select * into v_first from public.students
  where id = '20000000-0000-0000-0000-000000000001';
  if v_first.matricule is not null then
    raise exception 'legacy_matricule_must_remain_null_without_backfill';
  end if;
  if v_first.code_qr <> 'LEGACY-QR-OPAQUE' then
    raise exception 'legacy_qr_must_be_preserved';
  end if;

  select * into v_first from public.students
  where id = '20000000-0000-0000-0000-000000000002';

  insert into public.students (school_id, nom)
  values ('10000000-0000-0000-0000-000000000001', 'Student Two')
  returning * into v_second;

  insert into public.students (school_id, nom)
  values ('10000000-0000-0000-0000-000000000002', 'Other School Student')
  returning * into v_other_school;

  if v_first.matricule <> 'UNV-000001' or v_second.matricule <> 'UNV-000002' then
    raise exception 'school_matricules_must_be_monotonic';
  end if;
  if v_other_school.matricule <> 'UNV-000001' then
    raise exception 'matricule_sequence_must_be_school_scoped';
  end if;
  if v_first.code_qr = 'CLIENT-SPOOFED-QR'
     or v_first.code_qr !~ '^UV-[A-F0-9]{32}$'
     or v_first.code_qr = v_first.matricule then
    raise exception 'qr_must_be_server_generated_opaque_and_distinct';
  end if;
  if v_first.code_qr = v_second.code_qr then
    raise exception 'qr_tokens_must_be_unique';
  end if;

  begin
    update public.students set matricule = 'UNV-999999' where id = v_first.id;
    raise exception 'matricule_change_unexpectedly_succeeded';
  exception when sqlstate '22023' then
    null;
  end;

  v_old_qr := v_first.code_qr;
  v_new_qr := 'UV-' || upper(replace(gen_random_uuid()::text, '-', ''));
  perform set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000001', false);
  update public.students set code_qr = v_new_qr where id = v_first.id;

  select code_qr into v_new_qr from public.students where id = v_first.id;
  if v_new_qr = v_old_qr or v_new_qr !~ '^UV-[A-F0-9]{32}
  if not exists (
    select 1 from public.student_qr_token_history
    where school_id = v_first.school_id
      and student_id = v_first.id
      and token_hash = md5(v_old_qr)
      and revoked_by = '30000000-0000-0000-0000-000000000001'
  ) then
    raise exception 'old_qr_must_be_recorded_as_revoked';
  end if;

  update public.students set archived_at = now() where id = v_second.id;
  insert into public.students (school_id, nom)
  values ('10000000-0000-0000-0000-000000000001', 'Student Three')
  returning matricule into v_first.matricule;
  if v_first.matricule <> 'UNV-000003' then
    raise exception 'archived_matricule_must_not_be_reused';
  end if;

  if has_table_privilege('authenticated', 'public.student_matricule_counters', 'SELECT')
     or has_table_privilege('authenticated', 'public.student_qr_token_history', 'SELECT') then
    raise exception 'internal_identifier_tables_must_not_be_readable_by_authenticated';
  end if;
end;
$$;
 then
    raise exception 'rotation_must_issue_a_fresh_server_generated_qr';
  end if;
  if exists (select 1 from public.students where code_qr = v_old_qr) then
    raise exception 'rotated_qr_must_not_remain_active';
  end if;
  if not exists (
    select 1 from public.student_qr_token_history
    where school_id = v_first.school_id
      and student_id = v_first.id
      and token_hash = md5(v_old_qr)
      and revoked_by = '30000000-0000-0000-0000-000000000001'
  ) then
    raise exception 'old_qr_must_be_recorded_as_revoked';
  end if;

  update public.students set archived_at = now() where id = v_second.id;
  insert into public.students (school_id, nom)
  values ('10000000-0000-0000-0000-000000000001', 'Student Three')
  returning matricule into v_first.matricule;
  if v_first.matricule <> 'UNV-000003' then
    raise exception 'archived_matricule_must_not_be_reused';
  end if;

  if has_table_privilege('authenticated', 'public.student_matricule_counters', 'SELECT')
     or has_table_privilege('authenticated', 'public.student_qr_token_history', 'SELECT') then
    raise exception 'internal_identifier_tables_must_not_be_readable_by_authenticated';
  end if;
end;
$$;
