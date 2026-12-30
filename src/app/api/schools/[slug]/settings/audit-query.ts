import type { SchoolAccess } from "@/lib/school-access";
import type { SettingsHubAuditEntry } from "@/lib/settings-hub";

/**
 * Lecture du journal d'audit, colonnes de synthèse uniquement
 * (jamais old_data/new_data), strictement scopée à l'école de l'appelant.
 * L'appelant doit avoir déjà vérifié le rôle director/admin.
 */
export async function fetchSettingsAudit(
  access: SchoolAccess,
  limit = 20
): Promise<{ audit: SettingsHubAuditEntry[]; error: boolean }> {
  const { data, error } = await access.supabase
    .from("audit_logs")
    .select("id,action,created_at,actor_role,entity_table")
    .eq("school_id", access.school.id)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) return { audit: [], error: true };
  return {
    audit: (data ?? []).map((row) => ({
      id: row.id as string,
      action: row.action as string,
      created_at: row.created_at as string,
      actor_role: (row.actor_role as string | null) ?? null,
      entity_table: (row.entity_table as string | null) ?? null,
    })),
    error: false,
  };
}
