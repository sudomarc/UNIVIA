-- Restrict direct client-role table grants in the public schema.
--
-- RLS controls rows, but it does not restrict TRUNCATE, REFERENCES, TRIGGER
-- or MAINTAIN. Keep existing authenticated DML grants intact and require
-- every future table migration to grant only the DML it actually needs.

REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM anon;

REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON ALL TABLES IN SCHEMA public
  FROM authenticated;

-- Tables created by postgres in public must receive no implicit client grants.
-- Future migrations must explicitly grant required DML after defining RLS.
-- The service_role default privileges are intentionally unchanged.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL PRIVILEGES ON TABLES FROM anon, authenticated;
