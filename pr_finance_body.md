This PR implements the missing financial management features for P3 (Financial Management) as identified in the master mandate, plus critical RLS hardening for LMD and Admissions.

## New Migrations

### 1. Finance RBAC (P3 Features)
**Migration:** `20261215000000_finance_installments_payment_methods.sql`

**Tables added:**
- `payment_methods` (cash, bank_transfer, mobile_money, card, check, other)
- `installments` (multi-installment payment plans for fees)
- `student_credits` (auto-generated from overpayments)
- `student_credit_usages` (audit trail for credit usage)
- `scholarships` (full, partial, fee_specific exemptions)
- `overdue_alerts` (days overdue tracking)

**RLS Policies:**
- Accountant-only access to detailed finance data (after #304)
- Director/Admin can manage but not see detailed student finance
- Cross-tenant isolation enforced via `private.current_school_id()`

### 2. LMD/Admissions RLS Hardening
**Migration:** `20261210000001_rls_lmd_admissions_no_dev_bypass.sql`

**Purpose:** Removes all `private.is_platform_admin()` references from LMD and Admissions tables to prevent platform DEV bypass after migration #309 is applied.

**Tables updated:**
- `academic_years`, `semesters`, `faculties`, `departments`
- `programs`, `lmd_levels`, `curriculum_versions`, `ues`, `ecs`
- `administrative_enrollments`, `pedagogical_enrollments`, `academic_rules`
- `admission_programs`, `applications`, `application_documents`
- `application_events`, `candidate_notifications`
- Storage policies for `admission-documents` bucket

### 3. Existing Critical Migrations
- `20261130011800_block_platform_dev_tenant_rls_bypass.sql` (Issue #309)
  - Hardcodes `private.is_platform_admin()` to return `false`
  - Blocks DEV from resolving school memberships
  
- `20261210000000_finance_accountant_only_rls.sql` (Issue #304)
  - Restricts `payments` and `expenses` to accountant-only access
  - Removes director/admin access to detailed financial records

## New CI Integration Tests

- `postgres-finance-rbac` - Tests for new finance tables (payment_methods, installments, student_credits, scholarships, overdue_alerts)
- `postgres-lmd-admissions-rls` - Tests for LMD and Admissions tables after DEV bypass removal

## Security Enforcement

- Platform DEV role is explicitly blocked from tenant RLS bypass
- Accountant-only access to student financial details
- Cross-tenant isolation enforced at RLS and application layer
- Audit triggers on all financial tables

## Verification

- ✅ All 312 unit tests pass
- ✅ TypeScript typecheck passes
- ✅ ESLint passes (0 warnings)
- ✅ Next.js build succeeds

## Deployment Status

**NOT DEPLOYED TO PRODUCTION** — awaiting explicit authorization for Supabase deployment.

### Pre-deployment checklist:
1. Backup Production verified
2. Test migration on staging with `supabase/migrations/2026-11-16_frais_scolarite.sql`
3. Review RLS policies in Production
4. Verify `SUPABASE_SERVICE_ROLE_KEY` server-side only
5. Test with DEV, ADMIN, ACCOUNTANT, DIRECTOR accounts

## Related Issues
#302, #303, #304, #308, #309, #312, #313, #314, #316

## Order of Application
1. First: `20261130011800_block_platform_dev_tenant_rls_bypass.sql` (#309)
2. Then: `20261210000000_finance_accountant_only_rls.sql` (#304)
3. Then: `20261210000001_rls_lmd_admissions_no_dev_bypass.sql` (this PR)
4. Finally: `20261215000000_finance_installments_payment_methods.sql` (this PR)