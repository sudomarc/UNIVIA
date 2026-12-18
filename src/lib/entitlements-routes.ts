import { ModuleCode } from "@/lib/entitlements-catalog";

/**
 * Mappe un chemin API vers le module requis.
 * Utilisé pour appliquer les contrôles d'entitlement de façon cohérente.
 */
export const ROUTE_MODULE_MAP: Record<string, ModuleCode> = {
  // Core (toujours accessible)
  "/api/auth": "core",
  "/api/health": "core",
  "/api/activity": "core",
  "/api/scan": "core",
  "/api/dashboard": "core",

  // Academic
  "/api/students": "academic",
  "/api/courses": "academic",
  "/api/teachers": "academic",
  "/api/attendance": "academic",
  "/api/schools/[slug]/students": "academic",
  "/api/schools/[slug]/courses": "academic",
  "/api/schools/[slug]/teachers": "academic",
  "/api/schools/[slug]/scan": "academic",
  "/api/schools/[slug]/classes": "academic",
  "/api/schools/[slug]/academic-rules": "academic",
  "/api/schools/[slug]/academic-periods": "academic",
  "/api/schools/[slug]/curriculum-versions": "academic",
  "/api/schools/[slug]/faculties": "academic",
  "/api/schools/[slug]/departments": "academic",
  "/api/schools/[slug]/programs": "academic",
  "/api/schools/[slug]/ues": "academic",
  "/api/schools/[slug]/teaching-assignments": "academic",
  "/api/schools/[slug]/teaching-sessions": "academic",
  "/api/schools/[slug]/assessment-components": "academic",
  "/api/schools/[slug]/student-academic-paths": "academic",
  "/api/schools/[slug]/student-results": "academic",
  "/api/schools/[slug]/student-progressions": "academic",
  "/api/schools/[slug]/student-groups": "academic",
  "/api/schools/[slug]/semesters": "academic",
  "/api/schools/[slug]/academic-levels": "academic",
  "/api/schools/[slug]/administrative-enrollments": "academic",
  "/api/schools/[slug]/pedagogical-enrollments": "academic",
  "/api/schools/[slug]/academic-cycles": "academic",
  "/api/schools/[slug]/lmd-levels": "academic",

  // Finance
  "/api/scolarite": "finance",
  "/api/comptabilite": "finance",
  "/api/schools/[slug]/school-life/fees": "finance",
  "/api/schools/[slug]/accounting": "finance",
  "/api/schools/[slug]/accounting/payments": "finance",
  "/api/schools/[slug]/accounting/expenses": "finance",
  "/api/schools/[slug]/accounting/lookup": "finance",

  // Admin
  "/api/admin": "admin",
  "/api/schools/[slug]/members": "admin",
  "/api/schools/[slug]/settings": "admin",
  "/api/schools/[slug]/subscription": "admin",
  "/api/schools/[slug]/subscription/usage": "admin",
  "/api/schools/[slug]/subscription/invoices": "admin",
  "/api/schools/[slug]/support": "admin",

  // Communication
  "/api/notifications": "communication",
  "/api/schools/[slug]/school-life": "communication",

  // Admissions
  "/api/admissions": "admissions",
  "/api/schools/[slug]/admissions": "admissions",
};