-- Seed rows that depend on tables created by the finance-installments migration.
-- CI-only synthetic data; the setup fixture creates the tenant and legacy schema.
INSERT INTO public.payment_methods (school_id, name, type, is_active, config) VALUES
  ('10000000-0000-0000-0000-000000000001', 'Espèces', 'cash', true, '{}'::jsonb),
  ('10000000-0000-0000-0000-000000000001', 'Mobile Money', 'mobile_money', true, '{"provider": "orange"}'::jsonb),
  ('10000000-0000-0000-0000-000000000002', 'Chèque', 'check', true, '{}'::jsonb)
ON CONFLICT DO NOTHING;
