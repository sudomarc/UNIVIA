import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
import { sendNotification } from "@/lib/notifications";
import { canTransitionIncident, type IncidentStatus } from "@/lib/support-process";

type Context = { params: Promise<{ slug: string; id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STATUSES: readonly IncidentStatus[] = [
  "detecte",
  "confirme",
  "contenu",
  "en_recuperation",
  "resolu",
  "cloture",
];

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "incident_invalide" }, { status: 400 });

  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  if (!["director", "admin"].includes(auth.access.role)) {
    return NextResponse.json({ error: "permission_incident_requise" }, { status: 403 });
  }

  const rl = applyRateLimit(request, { max: 30, windowMs: 60_000, keyPrefix: "tenant:support:incidents:update" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const value = body as Record<string, unknown>;
  const nextStatus = value.status;
  const ownerId = typeof value.owner_id === "string" && UUID.test(value.owner_id)
    ? value.owner_id
    : null;
  const message = typeof value.message === "string" ? value.message.trim().slice(0, 5000) : null;
  const evidenceReference = typeof value.evidence_reference === "string"
    ? value.evidence_reference.trim().slice(0, 500)
    : null;
  if (!STATUSES.includes(nextStatus as IncidentStatus)) {
    return NextResponse.json({ error: "statut_incident_invalide" }, { status: 400 });
  }
  if (typeof value.owner_id === "string" && value.owner_id && !UUID.test(value.owner_id)) {
    return NextResponse.json({ error: "responsable_incident_invalide" }, { status: 400 });
  }

  const { data: incident, error: incidentError } = await auth.access.supabase
    .from("support_incidents")
    .select("id,school_id,status,reference")
    .eq("school_id", auth.access.school.id)
    .eq("id", id)
    .maybeSingle();
  if (incidentError) return NextResponse.json({ error: "incident_indisponible" }, { status: 500 });
  if (!incident) return NextResponse.json({ error: "incident_introuvable" }, { status: 404 });
  if (!canTransitionIncident(incident.status as IncidentStatus, nextStatus as IncidentStatus)) {
    return NextResponse.json({ error: "transition_incident_invalide" }, { status: 409 });
  }

  const now = new Date().toISOString();
  const updates: Record<string, unknown> = { status: nextStatus, updated_at: now };
  if (ownerId) {
    const { data: ownerMembership, error: ownerError } = await auth.access.supabase
      .from("school_memberships")
      .select("user_id")
      .eq("school_id", auth.access.school.id)
      .eq("user_id", ownerId)
      .eq("status", "active")
      .maybeSingle();
    if (ownerError) return NextResponse.json({ error: "responsable_incident_indisponible" }, { status: 500 });
    if (!ownerMembership) return NextResponse.json({ error: "responsable_incident_hors_tenant" }, { status: 403 });
    updates.owner_id = ownerId;
  }
  if (nextStatus === "confirme") updates.confirmed_at = now;
  if (nextStatus === "contenu") updates.contained_at = now;
  if (nextStatus === "en_recuperation") updates.recovered_at = now;
  if (nextStatus === "resolu") updates.resolved_at = now;
  if (nextStatus === "cloture") updates.closed_at = now;

  const { data, error } = await auth.access.supabase
    .from("support_incidents")
    .update(updates)
    .eq("school_id", auth.access.school.id)
    .eq("id", id)
    .select("id,reference,ticket_id,owner_id,severity,status,summary,impact,detected_at,confirmed_at,contained_at,recovered_at,resolved_at,closed_at,created_at,updated_at")
    .single();
  if (error) return NextResponse.json({ error: "incident_non_modifie" }, { status: 500 });

  await auth.access.supabase.from("support_incident_events").insert({
    incident_id: id,
    school_id: auth.access.school.id,
    actor_id: auth.access.userId,
    event_type: nextStatus === "confirme" ? "CONFIRMED"
      : nextStatus === "contenu" ? "CONTAINED"
        : nextStatus === "en_recuperation" ? "RECOVERY_STARTED"
          : nextStatus === "resolu" ? "RESOLVED"
            : nextStatus === "cloture" ? "CLOSED"
              : "DETECTED",
    from_status: incident.status,
    to_status: nextStatus,
    message,
    evidence_reference: evidenceReference,
  });

  await sendNotification(requestAccessToken(request) ?? "", {
    userId: auth.access.userId,
    templateCode: "support.incident.status_changed",
    data: {
      reference: incident.reference,
      status: nextStatus,
      from_status: incident.status,
      to_status: nextStatus,
    },
    channels: ["in_app"],
    priority: "high",
    schoolId: auth.access.school.id,
    schoolSlug: slug,
    actionUrl: `/${slug}/support`,
    actionLabel: "Voir l'incident",
  });

  const response = NextResponse.json({ incident: data });
  if (auth.access.session) setSessionCookies(response, auth.access.session);
  return response;
}
