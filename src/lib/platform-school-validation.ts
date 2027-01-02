export type PlatformSchoolPatch = {
  name?: string;
  status?: "active" | "suspended";
};

export type PlatformSchoolPatchResult =
  | { ok: true; value: PlatformSchoolPatch }
  | { ok: false; error: "corps_invalide" | "champs_invalides" | "nom_invalide" };

export function parsePlatformSchoolPatch(payload: unknown): PlatformSchoolPatchResult {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, error: "corps_invalide" };
  }

  const body = payload as Record<string, unknown>;
  const keys = Object.keys(body);
  if (
    keys.length === 0 ||
    keys.some((key) => key !== "name" && key !== "status") ||
    (Object.hasOwn(body, "name") && typeof body.name !== "string") ||
    (Object.hasOwn(body, "status") && body.status !== "active" && body.status !== "suspended")
  ) {
    return { ok: false, error: "champs_invalides" };
  }

  const value: PlatformSchoolPatch = {};
  if (Object.hasOwn(body, "name")) {
    const name = (body.name as string).trim();
    if (name.length < 2 || name.length > 160) {
      return { ok: false, error: "nom_invalide" };
    }
    value.name = name;
  }
  if (Object.hasOwn(body, "status")) {
    value.status = body.status as "active" | "suspended";
  }

  return { ok: true, value };
}
