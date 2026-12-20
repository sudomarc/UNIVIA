-- UNIVIA — traçabilité des corrections/annulations de dépenses (#D4).
-- Ajoute les colonnes nécessaires pour ne jamais modifier silencieusement
-- une dépense validée : acteur, date, motif de correction et d'annulation.
-- Migration additive, idempotente (IF NOT EXISTS). Aucune donnée existante
-- n'est modifiée. À appliquer selon la procédure de réconciliation (#130).

alter table public.expenses
  add column if not exists updated_at timestamptz;

alter table public.expenses
  add column if not exists corrected_by uuid references auth.users(id);

alter table public.expenses
  add column if not exists corrected_at timestamptz;

alter table public.expenses
  add column if not exists correction_reason text;

alter table public.expenses
  add column if not exists cancelled_at timestamptz;

alter table public.expenses
  add column if not exists cancelled_by uuid references auth.users(id);

alter table public.expenses
  add column if not exists cancellation_reason text;

create index if not exists expenses_school_cancelled_idx
  on public.expenses (school_id, cancelled_at);
