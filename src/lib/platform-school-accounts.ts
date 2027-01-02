import { randomBytes } from "node:crypto";

/**
 * Comptes d'école créés depuis l'admin Carbone (phase 3 symbiose,
 * décision Patrick 2027-01-01 : première connexion par mot de passe
 * temporaire, affiché une seule fois, changement obligatoire).
 *
 * Logique pure testable sans Next ni Supabase. Le drapeau de changement
 * obligatoire vit dans app_metadata (modifiable uniquement par le
 * service_role), jamais user_metadata que l'utilisateur peut éditer.
 */

export const SCHOOL_ACCOUNT_ROLES = [
  "director",
  "admin",
  "accountant",
  "registrar",
  "teacher",
  "admissions",
  "attendance_agent",
] as const;

export type SchoolAccountRole = (typeof SCHOOL_ACCOUNT_ROLES)[number];

export function isSchoolAccountRole(value: unknown): value is SchoolAccountRole {
  return typeof value === "string" &&
    (SCHOOL_ACCOUNT_ROLES as readonly string[]).includes(value);
}

export const MUST_CHANGE_PASSWORD_KEY = "must_change_password";

export function mustChangePassword(user: {
  app_metadata?: Record<string, unknown> | null;
} | null | undefined): boolean {
  return user?.app_metadata?.[MUST_CHANGE_PASSWORD_KEY] === true;
}

/** Alphabet sans caractères ambigus (0/O, 1/l/I) pour transmission orale/écrite. */
const TEMP_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
const TEMP_LENGTH = 20;

/**
 * Mot de passe temporaire fort, généré côté serveur, retourné une seule
 * fois à l'appelant. Jamais journalisé, jamais stocké en clair : Supabase
 * Auth ne conserve que son empreinte.
 */
export function generateTemporaryPassword(
  bytes: (size: number) => Buffer = randomBytes,
): string {
  const raw = bytes(TEMP_LENGTH * 2);
  let out = "";
  for (let i = 0; i < raw.length && out.length < TEMP_LENGTH; i += 1) {
    // Rejet des octets qui biaiseraient le modulo.
    const limit = 256 - (256 % TEMP_ALPHABET.length);
    if (raw[i] >= limit) continue;
    out += TEMP_ALPHABET[raw[i] % TEMP_ALPHABET.length];
  }
  while (out.length < TEMP_LENGTH) out += TEMP_ALPHABET[0];
  return out;
}

export type CreateSchoolAccountInput = {
  email: string;
  fullName: string;
  role: SchoolAccountRole;
  schoolId: string;
  confirmSecondDirector: boolean;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseCreateSchoolAccount(
  body: Record<string, unknown>,
): CreateSchoolAccountInput | null {
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";
  const schoolId = typeof body.school_id === "string" ? body.school_id.trim() : "";
  if (!EMAIL.test(email) || email.length > 254) return null;
  if (fullName.length > 100) return null;
  if (!isSchoolAccountRole(body.role)) return null;
  if (!UUID.test(schoolId)) return null;
  return {
    email,
    fullName,
    role: body.role,
    schoolId,
    confirmSecondDirector: body.confirm_second_director === true,
  };
}
