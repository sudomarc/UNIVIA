/**
 * Catalogue des modules et plans (utilisables côté client et serveur).
 * Les prix restent null tant qu'ils n'ont pas été validés commercialement.
 */

export type ModuleCode =
  | "core"
  | "academic"
  | "academic_advanced"
  | "finance"
  | "admin"
  | "communication"
  | "admissions";

export type PlanCode = "starter" | "professional" | "enterprise";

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

export const MODULES_CATALOG: ReadonlyArray<{
  code: ModuleCode;
  name: string;
  description: string;
  category: "core" | "academic" | "finance" | "admin" | "communication";
}> = [
  { code: "core", name: "Cœur UNIVIA", description: "Authentification, espace établissement et comptes de base", category: "core" },
  { code: "academic", name: "Enseignement académique essentiel", description: "Dossiers étudiants, classes, cours, emplois du temps et présences", category: "academic" },
  { code: "academic_advanced", name: "Académique avancé", description: "Notes, décisions académiques, validations et LMD", category: "academic" },
  { code: "finance", name: "Finances et comptabilité", description: "Frais, encaissements, reçus, dépenses et synthèses", category: "finance" },
  { code: "admin", name: "Administration avancée", description: "Équipe, paramètres, audit et imports", category: "admin" },
  { code: "communication", name: "Communication", description: "Notifications, messagerie et documents", category: "communication" },
  { code: "admissions", name: "Admissions et inscriptions", description: "Candidatures, pièces et workflows d'admission", category: "academic" },
] as const;

export const PLANS_CATALOG: ReadonlyArray<{
  code: PlanCode;
  name: string;
  description: string;
  price_monthly_gnf: number | null;
  price_yearly_gnf: number | null;
  max_schools: number;
  modules: ModuleCode[];
  max_users: number;
  max_students: number;
  max_storage_gb: number;
  features: string[];
}> = [
  {
    code: "starter",
    name: "Starter",
    description: "Le socle opérationnel pour un petit établissement",
    price_monthly_gnf: null,
    price_yearly_gnf: null,
    max_schools: 1,
    modules: ["core", "academic"],
    max_users: 3,
    max_students: 100,
    max_storage_gb: 1,
    features: [
      "3 comptes utilisateurs",
      "100 étudiants actifs",
      "Fiches étudiants essentielles",
      "Classes, cours et emploi du temps",
      "Pointage QR et registre quotidien",
      "1 Go de stockage",
    ],
  },
  {
    code: "professional",
    name: "Professionnel",
    description: "La gestion académique et financière quotidienne",
    price_monthly_gnf: null,
    price_yearly_gnf: null,
    max_schools: 1,
    modules: ["core", "academic", "academic_advanced", "finance", "admin"],
    max_users: 15,
    max_students: 1000,
    max_storage_gb: 5,
    features: [
      "15 comptes utilisateurs",
      "1 000 étudiants actifs",
      "Tous les modules Starter",
      "Frais, encaissements, reçus et dépenses",
      "Synthèses financières",
      "Gestion d'équipe, rôles, audit et imports",
      "5 Go de stockage",
    ],
  },
  {
    code: "enterprise",
    name: "Entreprise",
    description: "Les capacités avancées pour un établissement de grande taille",
    price_monthly_gnf: null,
    price_yearly_gnf: null,
    max_schools: 1,
    modules: ["core", "academic", "academic_advanced", "finance", "admin", "communication", "admissions"],
    max_users: 50,
    max_students: 5000,
    max_storage_gb: 25,
    features: [
      "50 comptes utilisateurs",
      "5 000 étudiants actifs",
      "Tous les modules Professionnel",
      "Communication, notifications et documents",
      "Admissions et workflow d'inscription, lorsque disponibles et validés",
      "25 Go de stockage",
    ],
  },
] as const;
