# UNIVIA — Release Procedure

**Version**: 1.0  
**Last Updated**: 2026-12-04  
**Owner**: Platform Team

---

## Overview

This document describes the secure, reproducible process for releasing UNIVIA to Production. The procedure ensures:

- All security issues are resolved before deployment
- Migrations are reconciled and verified
- Changes are validated through comprehensive CI
- Rollback capability exists and is tested

---

## Pre-Deployment Checklist

### ✅ Security Gates (ALL MUST PASS)

| Check | CI Job | Issue | Status |
|-------|--------|-------|--------|
| Financial confidentiality (accountant-only RLS) | `postgres-finance-rls` | #304 | ☐ |
| PostgreSQL ACL least privilege | `postgres-acl` | #308 | ☐ |
| Platform DEV RLS bypass removed | `postgres-tenant-isolation` | #309 | ☐ |
| Auth leaked password protection enabled | Manual (Supabase Dashboard) | #315 | ☐ |
| Migration safety (no dangerous patterns) | `postgres-migration-safety` | — | ☐ |
| Migration rollback/forward-fix tested | `postgres-migration-rollback` | — | ☐ |

### ✅ Code Quality Gates (ALL MUST PASS)

| Check | CI Job |
|-------|--------|
| TypeScript type checking | `typecheck` |
| ESLint (zero warnings) | `lint` |
| Unit tests (web + mobile) | `test` |
| Web build | `build` |
| E2E Config Validation | `e2e` |

### ✅ Migration Reconciliation

- [ ] Migration inventory documented (`docs/MIGRATION_RECONCILIATION_PLAN.md` current)
- [ ] All local migrations accounted for (applied or documented as gaps)
- [ ] Object-by-object diff between Git and Production completed
- [ ] Marker migrations created and verified for Phase 1 tables
- [ ] Critical migrations (Phase 2) have execution plans with rollback/forward-fix

### ✅ Infrastructure

- [ ] Vercel Preview deployment successful for current PR/commit
- [ ] Environment variables configured in Vercel (production)
- [ ] Supabase Production accessible and healthy
- [ ] Database backup verified (within 24 hours)

---

## Deployment Process

### Option A: Automated Production Deploy (on merge to main)

1. **Merge PR to `main`** only after all CI checks pass
2. **GitHub Actions** automatically triggers `vercel-deploy.yml` → `production-deploy` job
3. **Environment protection** requires manual approval in GitHub (configured in repo settings)
4. **Maintainer approves** → deployment proceeds
5. **Post-deploy health check** runs automatically

### Option B: Manual Production Deploy (via workflow_dispatch)

1. Go to **Actions → Vercel Deploy → Run workflow**
2. Select **environment: production**
3. Confirm all checklist items are ✅
4. Run workflow
5. Monitor deployment and health checks

### Option C: Emergency Hotfix

1. Create `hotfix/*` branch from `main`
2. Make minimal fix
3. Run full CI (must pass)
4. Merge to `main` or deploy manually via Option B

---

## Post-Deployment Verification

Run within **15 minutes** of deployment:

### Automated (in CI)
- [ ] Health endpoint: `GET https://univia.app/api/health` returns 200
- [ ] Smoke test: Key API routes respond (schools, auth, finance)

### Manual (maintainer)
- [ ] Login as Super Admin → verify platform access
- [ ] Login as School Director → verify tenant isolation
- [ ] Login as Accountant → verify finance access (accountant-only)
- [ ] Login as Teacher → verify course/attendance access
- [ ] Login as Student → verify student portal
- [ ] Test Scanner PWA → QR scan works

### Database Verification (read-only)
```bash
# Verify migrations applied
supabase migration list --project-ref hdfefhltqyxiqnuruhlp

# Verify critical tables
psql "$PROD_READONLY_URL" -c "
  SELECT schemaname, tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;
"

# Verify RLS enabled
psql "$PROD_READONLY_URL" -c "
  SELECT schemaname, tablename, rowsecurity
  FROM pg_tables
  WHERE schemaname = 'public' AND rowsecurity = true
  ORDER BY tablename;
"
```

---

## Rollback Procedure

### Automatic Rollback (failed health check)
If the production deployment health check fails:
1. GitHub Actions marks deployment as failed
2. **Manual intervention required** - do NOT auto-rollback (could be transient)

### Manual Rollback (via Vercel CLI)
```bash
# 1. Install Vercel CLI
npm install -g vercel@latest

# 2. Authenticate
vercel login

# 3. List recent deployments
vercel ls

# 4. Rollback to previous
vercel rollback [deployment-url] --yes

# 5. Verify rollback
curl -f https://univia.app/api/health
```

### Manual Rollback (via GitHub Actions)
1. Go to **Actions → Vercel Deploy**
2. Run workflow → **environment: rollback**
3. Or use Vercel dashboard: **Deployments → ... → Rollback**

### Rollback Verification
- [ ] Health check passes
- [ ] Key user flows work
- [ ] No data inconsistency (run read-only queries)
- [ ] Document incident in GitHub issue

---

## Emergency Contacts

| Role | Contact | Escalation |
|------|---------|------------|
| Platform Maintainer | @sudomarc | Primary |
| Database Admin | [TBD] | Secondary |
| Vercel Support | Vercel Dashboard | Infrastructure |
| Supabase Support | Supabase Dashboard | Database |

---

## Release Communication

### Pre-Release (24h before)
- Post in `#univia-releases` Slack channel
- Tag relevant stakeholders
- Include: version, changes, migration status

### Post-Release (immediate)
- Confirm deployment in `#univia-releases`
- Update GitHub release notes (auto-generated from PR titles)
- Close related issues with `Fixes #XXX`

### Post-Release (24h after)
- Verify no regression reports
- Update migration reconciliation doc if Production schema changed
- Archive deployment logs

---

## Versioning

- **Format**: `MAJOR.MINOR.PATCH` (SemVer)
- **Major**: Breaking changes, major schema migrations
- **Minor**: New features, additive migrations
- **Patch**: Bug fixes, security patches, forward-fixes

Current version tracked in:
- `package.json` (web)
- `mobile/package.json` (mobile)
- `vercel.json` (deployment config)

---

## Migration Deployment (Separate from Code Deploy)

**⚠️ Code deployment ≠ Migration deployment**

Migrations to Supabase Production require:
1. **Separate authorization** from maintainer
2. **Verified backup** (point-in-time recovery tested)
3. **Execution plan** with step-by-step validation
4. **Rollback/forward-fix plan** per migration
5. **Human review** at each step

See `docs/MIGRATION_RECONCILIATION_PLAN.md` for current status and procedures.

---

## Compliance Checklist

- [ ] No secrets in code/logs
- [ ] No real student data in tests
- [ ] GDPR: Data processing agreements current
- [ ] Security scan: No critical vulnerabilities
- [ ] Dependencies: No high/critical audit findings
- [ ] Accessibility: WCAG 2.1 AA compliance verified

---

## Appendix: Quick Reference Commands

```bash
# Check CI status
gh run list --limit 5 --workflow=CI

# Trigger manual production deploy
gh workflow run vercel-deploy.yml -f environment=production

# Check Vercel deployments
vercel ls --scope=univia

# View Production logs
vercel logs [deployment-url] --scope=univia

# Database read-only access
psql "$PROD_READONLY_URL"
```