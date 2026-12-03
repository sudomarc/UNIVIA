INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_table, entity_id, old_data, new_data, school_id)
VALUES
  ('00000000-0000-0000-0000-000000000002', 'director', 'UPDATE', 'students', '30000000-0000-0000-0000-000000000001', '{"private":"school-a"}', '{"private":"school-a-new"}', '10000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000003', 'admin', 'UPDATE', 'students', '30000000-0000-0000-0000-000000000002', '{"private":"school-b"}', '{"private":"school-b-new"}', '10000000-0000-0000-0000-000000000002');
