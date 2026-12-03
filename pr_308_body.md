This PR implements the PostgreSQL least-privilege ACL migration (Issue #308) and adds CI integration test for student photos private storage (Issue #162).

**Changes:**

1. **PostgreSQL ACL Migration (Issue #308)**
   - Migration `20261130010500_restrict_public_table_acl_defaults.sql` revokes `TRUNCATE`, `REFERENCES`, `TRIGGER`, `MAINTAIN` from `authenticated` role on all public schema tables
   - Preserves legitimate DML grants (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) for 7 operational tables: `attendance`, `classes`, `courses`, `expenses`, `fees`, `payments`, `students`
   - Prevents future tables created by `postgres` role from inheriting client grants via default privileges
   - Service role defaults preserved

2. **CI Integration Test: postgres-acl**
   - Prepares synthetic pre-migration grants (over-granted state)
   - Applies the ACL migration to ephemeral PostgreSQL 17
   - Verifies effective table privileges and default ACLs with catalog queries
   - Tests future table creation inherits no client grants

3. **Student Photos Private Storage CI Test (Issue #162)**
   - New CI job: `postgres-student-photos-private`
   - Validates private bucket creation, legacy photo migration to tenant folders
   - Verifies RLS policies on `storage.objects`: read/upload/update for director/admin/registrar, delete for director/admin only
   - Tests cross-tenant isolation: school A cannot access school B photos
   - Tests role-based access: teacher/accountant/DEV denied, director/admin allowed
   - Tests `photo_url` column references private bucket

**Security Verification:**
- No `anon` role table privileges in public schema
- No `authenticated` role structural privileges (TRUNCATE/REFERENCES/TRIGGER/MAINTAIN)
- All 7 operational tables retain DML grants for legitimate app operations
- Service role unchanged (server-side only)
- Future tables inherit zero client grants
- Private storage: tenant isolation enforced, no cross-school access

**No Production mutations** — all work is local/CI only, awaiting explicit authorization for Supabase deployment.

**CI Jobs Added/Modified:**
- `postgres-acl` (existing, now tested)
- `postgres-student-photos-private` (new)

**Tests:**
- All 312 unit tests pass
- TypeScript typecheck passes
- ESLint passes (0 warnings)
- Next.js build succeeds

Closes #308
Closes #162