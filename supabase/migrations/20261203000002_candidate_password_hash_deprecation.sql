-- Supabase Auth is the only password store; retain legacy values but stop requiring candidates.password_hash.
begin;
alter table public.candidates alter column password_hash drop not null;
comment on column public.candidates.password_hash is
  'Deprecated and unused. Candidate credentials are stored exclusively by Supabase Auth; this nullable column remains only for legacy compatibility.';
commit;
