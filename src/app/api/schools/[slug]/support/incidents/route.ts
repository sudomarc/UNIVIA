import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
import { sendNotification } from "@/lib/notifications";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";

type Context = { params: Promise<{ slug: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SEVERITIES = ["SEV-1", "SEV-2", "SEV-3", "SEV-4"] as const;

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  if (!["director", "admin"].includes(auth.access.role)) {
    return NextResponse.json({ error: "permission_incident_requise" }, { status: 403 });
  }

  // Vérifier l'entitlement pour le module admin
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(auth.access, "admin");
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }

  const { data, error } = await auth.access.supabase
    .from("support_incidents")
    .select("id,reference,ticket_id,owner_id,severity,status,summary,impact,detected_at,confirmed_at,contained_at,recovered_at,resolved_at,closed_at,created_at,updated_at")
    .eq("school_id", auth.access.school.id)
    .order("detected_at", { ascending: false })
    .limit(100);
  if (error) return NextResponse.json({ error: "incidents_indisponibles" }, { status: 500 });

  const response = NextResponse.json({ incidents: data ?? [] });
  if (auth.access.session) setSessionCookies(response, auth.access.session);
  return response;
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  if (!["director", "admin"].includes(auth.access.role)) {
    return NextResponse.json({ error: "permission_incident_requise" }, { status: 403 });
  }

  // Vérifier l'entitlement pour le module admin
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(auth.access, "admin");
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:support:incidents:create" });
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
  const severity = value.severity;
  const summary = typeof value.summary === "string" ? value.summary.trim() : "";
  const impact = typeof value.impact === "string" ? value.impact.trim() : null;
  const ticketId = typeof value.ticket_id === "string" && UUID.test(value.ticket_id)
    ? value.ticket_id
    : null;
  if (
    !SEVERITIES.includes(severity as (typeof SEVERITIES)[number]) ||
    summary.length < 3 ||
    summary.length > 500 ||
    (impact !== null && impact.length > 2000)
  ) {
    return NextResponse.json({ error: "champs_incident_invalides" }, { status: 400 });
  }

  if (ticketId) {
    const { data: ticket } = await auth.access.supabase
      .from("support_tickets")
      .select("id")
      .eq("school_id", auth.access.school.id)
      .eq("id", ticketId)
      .maybeSingle();
    if (!ticket) return NextResponse.json({ error: "ticket_incident_introuvable" }, { status: 404 });
  }

  const now = new Date();
  const reference = `INC-${now.getUTCFullYear()}-${Math.floor(Math.random() * 0xffff).toString(16).padStart(4, "0").toUpperCase()}`;
  const { data, error } = await auth.access.supabase
    .from("support_incidents")
    .insert({
      school_id: auth.access.school.id,
      reference,
      ticket_id: ticketId,
      owner_id: auth.access.userId,
      severity,
      status: "detecte",
      summary,
      impact,
      detected_at: now.toISOString(),
    })
    .select("id,reference,ticket_id,owner_id,severity,status,summary,impact,detected_at,created_at")
    .single();
  if (error) {
    return NextResponse.json({
      error: error.code === "23505" ? "reference_incident_dupliquee" : "incident_non_cree",
    }, { status: error.code === "23505" ? 409 : 500 });
  }

  await auth.access.supabase.from("support_incident_events").insert({
    incident_id: data.id,
    school_id: auth.access.school.id,
    actor_id: auth.access.userId,
    event_type: "DETECTED",
    from_status: null,
    to_status: "detecte",
    message: null,
  });

  await sendNotification(requestAccessToken(request) ?? "", {
    userId: auth.access.userId,
    templateCode: "support.incident.created",
    data: { reference: data.reference, severity: data.severity },
    channels: ["in_app"],
    priority: "high",
    schoolId: auth.access.school.id,
    schoolSlug: slug,
    actionUrl: `/${slug}/support`,
    actionLabel: "Voir l'incident",
  });

  const response = NextResponse.json({ incident: data }, { status: 201 });
  if (auth.access.session) setSessionCookies(response, auth.access.session);
  return response;
}
