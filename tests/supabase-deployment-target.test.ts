import test from "node:test";
import assert from "node:assert/strict";
import { validateSupabaseDeploymentTarget } from "../scripts/validate-supabase-deployment-target.mjs";

const productionRef = "hdfefhltqyxiqnuruhlp";
const stagingRef = "abcdefghij1234567890";
const otherRef = "zbcdefghij1234567890";
const requiredKeys = {
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_publishable_test_only",
  SUPABASE_SERVICE_ROLE_KEY: "server_secret_test_only",
};

test("local and GitHub CI builds are not treated as Vercel deployments", () => {
  assert.deepEqual(
    validateSupabaseDeploymentTarget({
      NEXT_PUBLIC_SUPABASE_URL: "https://placeholder.supabase.co",
    }),
    { deployment: "local-or-ci", projectRef: null },
  );
});

test("Production accepts only the configured Production project", () => {
  assert.deepEqual(
    validateSupabaseDeploymentTarget({
      VERCEL_ENV: "production",
      NEXT_PUBLIC_SUPABASE_URL: `https://${productionRef}.supabase.co`,
      ...requiredKeys,
    }),
    { deployment: "production", projectRef: productionRef },
  );
});

test("Production rejects a different Supabase project", () => {
  assert.throws(
    () => validateSupabaseDeploymentTarget({
      VERCEL_ENV: "production",
      NEXT_PUBLIC_SUPABASE_URL: `https://${stagingRef}.supabase.co`,
      ...requiredKeys,
    }),
    /Production doit pointer/,
  );
});

test("Preview requires an explicit staging project reference", () => {
  assert.throws(
    () => validateSupabaseDeploymentTarget({
      VERCEL_ENV: "preview",
      NEXT_PUBLIC_SUPABASE_URL: `https://${stagingRef}.supabase.co`,
      ...requiredKeys,
    }),
    /UNIVIA_STAGING_SUPABASE_PROJECT_REF/,
  );
});

test("Preview cannot use the Production project", () => {
  assert.throws(
    () => validateSupabaseDeploymentTarget({
      VERCEL_ENV: "preview",
      NEXT_PUBLIC_SUPABASE_URL: `https://${productionRef}.supabase.co`,
      UNIVIA_STAGING_SUPABASE_PROJECT_REF: productionRef,
      ...requiredKeys,
    }),
    /ne peut jamais utiliser/,
  );
});

test("Preview accepts only the explicitly configured staging project", () => {
  assert.deepEqual(
    validateSupabaseDeploymentTarget({
      VERCEL_ENV: "preview",
      NEXT_PUBLIC_SUPABASE_URL: `https://${stagingRef}.supabase.co`,
      UNIVIA_STAGING_SUPABASE_PROJECT_REF: stagingRef,
      ...requiredKeys,
    }),
    { deployment: "preview", projectRef: stagingRef },
  );
});

test("Preview rejects a URL that differs from the staging project reference", () => {
  assert.throws(
    () => validateSupabaseDeploymentTarget({
      VERCEL_ENV: "preview",
      NEXT_PUBLIC_SUPABASE_URL: `https://${otherRef}.supabase.co`,
      UNIVIA_STAGING_SUPABASE_PROJECT_REF: stagingRef,
      ...requiredKeys,
    }),
    /ne correspond pas à la référence du projet staging/,
  );
});

test("Vercel deployments require the server-side service key without printing it", () => {
  assert.throws(
    () => validateSupabaseDeploymentTarget({
      VERCEL_ENV: "preview",
      NEXT_PUBLIC_SUPABASE_URL: `https://${stagingRef}.supabase.co`,
      UNIVIA_STAGING_SUPABASE_PROJECT_REF: stagingRef,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: requiredKeys.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    }),
    /SUPABASE_SERVICE_ROLE_KEY/,
  );
});

test("invalid URLs are rejected", () => {
  assert.throws(
    () => validateSupabaseDeploymentTarget({
      VERCEL_ENV: "preview",
      NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321",
      UNIVIA_STAGING_SUPABASE_PROJECT_REF: stagingRef,
      ...requiredKeys,
    }),
    /HTTPS/,
  );
});
