/**
 * Catalogue des modules et plans (utilisables côté client et serveur).
 * Sans "use server" pour être importable partout.
 */

/**
 * Codes des modules fonctionnels UNIVIA.
 * Doit correspondre à la table `public.modules`.
 */
export type ModuleCode =
  | "core"
  | "academic"
  | "academic_advanced"
  | "finance"
  | "admin"
  | "communication"
  | "admissions";

/**
 * Codes des plans d'abonnement.
 * Doit correspondre à la table `public.plans`.
 */
export type PlanCode = "starter" | "professional" | "enterprise";

/**
 * Entitlements résolus pour une école.
 * Reflète la vue `school_entitlements` + modules actifs.
 */
export interface SchoolEntitlements {
  school_id: string;
  plan_id: string | null;
  subscription_status: string | null;
  active_modules: ModuleCode[];
  max_users: number;
  max_students: number;
  max_storage_gb: number;
  can_use_module_academic: boolean;
  can_use_module_finance: boolean;
  can_use_module_admin: boolean;
  can_use_module_communication: boolean;
  can_use_module_admissions: boolean;
}

/**
 * Liste des modules avec leur catégorie (pour UI sélection plan).
 */
export const MODULES_CATALOG: ReadonlyArray<{
  code: ModuleCode;
  name: string;
  description: string;
  category: "core" | "academic" | "finance" | "admin" | "communication";
}> = [
  { code: "core", name: "Cœur UNIVIA", description: "Auth, dashboard, utilisateurs de base", category: "core" },
  { code: "academic", name: "Enseignement Académique", description: "Cours, présences, emplois du temps, notes, LMD", category: "academic" },
  { code: "academic_advanced", name: "Académique avancé", description: "Notes, règles académiques, validations et LMD", category: "academic" },
  { code: "finance", name: "Finances & Comptabilité", description: "Frais, paiements, dépenses, grand livre", category: "finance" },
  { code: "admin", name: "Administration Avancée", description: "Équipe, paramètres, audit, imports", category: "admin" },
  { code: "communication", name: "Communication", description: "Notifications, messagerie, documents", category: "communication" },
  { code: "admissions", name: "Admissions & Inscriptions", description: "Candidatures, documents, workflows", category: "academic" },
] as const;

/**
 * Liste des plans disponibles (pour UI tarification).
 */
export const PLANS_CATALOG: ReadonlyArray<{
  code: PlanCode;
  name: string;
  description: string;
  price_monthly_gnf: number;
  price_yearly_gnf: number;
  modules: ModuleCode[];
  max_users: number;
  max_students: number;
  max_storage_gb: number;
}> = [
  {
    code: "starter",
    name: "Starter",
    description: "Pour petites écoles - modules core + academic",
    price_monthly_gnf: 50000,
    price_yearly_gnf: 500000,
    modules: ["core", "academic"],
    max_users: 50,
    max_students: 1000,
    max_storage_gb: 2,
  },
  {
    code: "professional",
    name: "Professionnel",
    description: "Écoles moyennes - tous modules sauf admissions",
    price_monthly_gnf: 150000,
    price_yearly_gnf: 1500000,
    modules: ["core", "academic", "finance", "admin", "communication"],
    max_users: 200,
    max_students: 5000,
    max_storage_gb: 10,
  },
  {
    code: "enterprise",
    name: "Entreprise",
    description: "Grandes écoles / groupes - tous modules + multi-écoles",
    price_monthly_gnf: 300000,
    price_yearly_gnf: 3000000,
    modules: ["core", "academic", "finance", "admin", "communication", "admissions"],
    max_users: 1000,
    max_students: 20000,
    max_storage_gb: 50,
  },
] as const;