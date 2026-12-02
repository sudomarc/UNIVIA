import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
import { sendNotification } from "@/lib/notifications";
import { canTransitionTicket, type TicketStatus } from "@/lib/support-process";

type Context = { params: Promise<{ slug: string; id: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STATUSES: readonly TicketStatus[] = [
  "nouveau",
  "triage",
  "affecte",
  "en_cours",
  "attente_client",
  "resolu",
  "ferme",
  "annule",
];

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) {
    return NextResponse.json({ error: "ticket_invalide" }, { status: 400 });
  }
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  if (auth.access.role !== "director" && auth.access.role !== "admin") {
    return NextResponse.json({ error: "permission_support_requise" }, { status: 403 });
  }
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 30, windowMs: 60_000, keyPrefix: "tenant:support:tickets:update" });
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
  if (!STATUSES.includes(nextStatus as TicketStatus)) {
    return NextResponse.json({ error: "statut_ticket_invalide" }, { status: 400 });
  }
  if (typeof value.owner_id === "string" && value.owner_id && !UUID.test(value.owner_id)) {
    return NextResponse.json({ error: "responsable_ticket_invalide" }, { status: 400 });
  }

  const { data: ticket, error: ticketError } = await access.supabase
    .from("support_tickets")
    .select("id,school_id,owner_id,requester_id,status,reference")
    .eq("school_id", access.school.id)
    .eq("id", id)
    .maybeSingle();
  if (ticketError) return NextResponse.json({ error: "ticket_indisponible" }, { status: 500 });
  if (!ticket) return NextResponse.json({ error: "ticket_introuvable" }, { status: 404 });
  if (!canTransitionTicket(ticket.status as TicketStatus, nextStatus as TicketStatus)) {
    return NextResponse.json({ error: "transition_ticket_invalide" }, { status: 409 });
  }

  const now = new Date().toISOString();
  const updates: Record<string, unknown> = {
    status: nextStatus,
    updated_at: now,
  };
  if (ownerId) {
    const { data: ownerMembership, error: ownerError } = await access.supabase
      .from("school_memberships")
      .select("user_id")
      .eq("school_id", access.school.id)
      .eq("user_id", ownerId)
      .eq("status", "active")
      .maybeSingle();
    if (ownerError) return NextResponse.json({ error: "responsable_ticket_indisponible" }, { status: 500 });
    if (!ownerMembership) return NextResponse.json({ error: "responsable_ticket_hors_tenant" }, { status: 403 });
    updates.owner_id = ownerId;
  }
  if (nextStatus === "resolu") updates.resolved_at = now;
  if (nextStatus === "ferme") updates.closed_at = now;

  const { data, error } = await access.supabase
    .from("support_tickets")
    .update(updates)
    .eq("school_id", access.school.id)
    .eq("id", id)
    .select("id,reference,requester_id,owner_id,category,priority,status,subject,description,created_at,updated_at,resolved_at,closed_at")
    .single();
  if (error) return NextResponse.json({ error: "ticket_non_modifie" }, { status: 500 });

  await access.supabase.from("support_ticket_events").insert({
    ticket_id: id,
    school_id: access.school.id,
    actor_id: access.userId,
    event_type: "STATUS_CHANGED",
    from_status: ticket.status,
    to_status: nextStatus,
    message: null,
  });

  await sendNotification(requestAccessToken(request) ?? "", {
    userId: ticket.requester_id ?? access.userId,
    templateCode: "support.ticket.status_changed",
    data: {
      reference: ticket.reference,
      status: nextStatus,
      from_status: ticket.status,
      to_status: nextStatus,
    },
    channels: ["in_app"],
    priority: "normal",
    schoolId: access.school.id,
    schoolSlug: slug,
    actionUrl: `/${slug}/support`,
    actionLabel: "Voir le support",
  });

  const response = NextResponse.json({ ticket: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
