import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase, requestAccessToken } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";

/**
 * GET /api/notifications/preferences — Préférences de notification de l'utilisateur.
 */
export async function GET(request: NextRequest) {
  const accessToken = requestAccessToken(request);

  const supabase = createServerSupabase(accessToken);
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) {
    return NextResponse.json({ error: "session_requise" }, { status: 401 });
  }

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "api:notifications:prefs" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const { data, error } = await supabase
    .from("user_notification_preferences")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) return NextResponse.json({ error: "preferences_indisponibles" }, { status: 500 });

  // Defaults si pas de préférences
  const preferences = data ?? {
    user_id: user.id,
    school_id: null,
    in_app_enabled: true,
    email_enabled: true,
    push_enabled: false,
    // Décision Patrick 2026-12-30 (#221) : WhatsApp d'abord, SMS secours.
    // Activés par défaut, mais sans numéro explicite rien ne part
    // (simulation honnête, real_send=false) ; désactivables un par un.
    sms_enabled: true,
    whatsapp_enabled: true,
    phone_e164: null,
    opted_out_events: [],
    category_preferences: {},
    quiet_hours_start: null,
    quiet_hours_end: null,
    digest_frequency: "none",
  };

  return NextResponse.json({ preferences });
}

/**
 * PATCH /api/notifications/preferences — Met à jour les préférences.
 */
export async function PATCH(request: NextRequest) {
  const accessToken = requestAccessToken(request);

  const supabase = createServerSupabase(accessToken);
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) {
    return NextResponse.json({ error: "session_requise" }, { status: 401 });
  }

  const rl = applyRateLimit(request, { max: 30, windowMs: 60_000, keyPrefix: "api:notifications:prefs:update" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;

  const allowedFields = [
    "in_app_enabled", "email_enabled", "push_enabled", "sms_enabled",
    "whatsapp_enabled", "phone_e164", "opted_out_events",
    "category_preferences", "quiet_hours_start", "quiet_hours_end", "digest_frequency",
  ];

  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  for (const field of allowedFields) {
    if (body[field] === undefined) continue;

    if (field === "digest_frequency") {
      const val = typeof body[field] === "string" ? body[field] : "";
      if (!["none", "daily", "weekly"].includes(val)) {
        return NextResponse.json({ error: "digest_frequency_invalide" }, { status: 400 });
      }
      updates[field] = val;
    } else if (field === "phone_e164") {
      // Numéro explicite E.164 ou retrait (null) ; jamais deviné (#586).
      const val = body[field] === null ? null : typeof body[field] === "string" ? body[field].trim() : "";
      if (val !== null && !/^\+[1-9]\d{6,14}$/.test(val)) {
        return NextResponse.json({ error: "numero_invalide" }, { status: 400 });
      }
      updates[field] = val;
    } else if (field === "opted_out_events") {
      const val = body[field];
      if (
        !Array.isArray(val) ||
        val.length > 20 ||
        val.some((item) => typeof item !== "string" || !/^[a-z_]+\.[a-z_]+$/.test(item))
      ) {
        return NextResponse.json({ error: "desabonnements_invalides" }, { status: 400 });
      }
      updates[field] = [...new Set(val)];
    } else if (field === "category_preferences") {
      if (typeof body[field] !== "object" || body[field] === null) {
        return NextResponse.json({ error: "category_preferences_invalide" }, { status: 400 });
      }
      updates[field] = body[field];
    } else if (field === "quiet_hours_start" || field === "quiet_hours_end") {
      const val = typeof body[field] === "string" ? body[field] : null;
      if (val !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(val)) {
        return NextResponse.json({ error: "heure_invalide" }, { status: 400 });
      }
      updates[field] = val;
    } else if (typeof body[field] === "boolean") {
      updates[field] = body[field];
    }
  }

  if (Object.keys(updates).length === 1) { // only updated_at
    return NextResponse.json({ error: "aucune_modification" }, { status: 400 });
  }

  const { error } = await supabase
    .from("user_notification_preferences")
    .upsert({ user_id: user.id, ...updates }, { onConflict: "user_id" });

  if (error) return NextResponse.json({ error: "mise_a_jour_impossible" }, { status: 500 });

  return NextResponse.json({ success: true });
}