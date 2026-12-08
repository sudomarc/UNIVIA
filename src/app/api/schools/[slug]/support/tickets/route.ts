import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
import { sendNotification } from "@/lib/notifications";
import {
  createSupportReference,
  isSupportCategory,
  isSupportPriority,
} from "@/lib/support-process";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";

type Context = { params: Promise<{ slug: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;

  // Vérifier l'entitlement pour le module admin
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(access, "admin");
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:support:tickets:list" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const { data, error } = await access.supabase
    .from("support_tickets")
    .select("id,reference,requester_id,owner_id,category,priority,status,subject,description,created_at,updated_at,resolved_at,closed_at")
    .eq("school_id", access.school.id)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) return NextResponse.json({ error: "tickets_indisponibles" }, { status: 500 });

  const response = NextResponse.json({ tickets: data ?? [] });
  if (access.session) setSessionCookies(response, access.session);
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
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:support:tickets:create" });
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
  const category = value.category;
  const priority = value.priority;
  const subject = typeof value.subject === "string" ? value.subject.trim() : "";
  const description = typeof value.description === "string" ? value.description.trim() : "";
  if (
    !isSupportCategory(category) ||
    !isSupportPriority(priority) ||
    subject.length < 3 ||
    subject.length > 160 ||
    description.length < 3 ||
    description.length > 5000
  ) {
    return NextResponse.json({ error: "champs_ticket_invalides" }, { status: 400 });
  }

  const reference = createSupportReference(category);
  const { data, error } = await access.supabase
    .from("support_tickets")
    .insert({
      school_id: access.school.id,
      reference,
      requester_id: access.userId,
      category,
      priority,
      status: "nouveau",
      subject,
      description,
    })
    .select("id,reference,requester_id,owner_id,category,priority,status,subject,description,created_at,updated_at")
    .single();
  if (error) {
    return NextResponse.json({
      error: error.code === "23505" ? "reference_ticket_dupliquee" : "ticket_non_cree",
    }, { status: error.code === "23505" ? 409 : 500 });
  }

  await access.supabase.from("support_ticket_events").insert({
    ticket_id: data.id,
    school_id: access.school.id,
    actor_id: access.userId,
    event_type: "CREATED",
    from_status: null,
    to_status: "nouveau",
    message: null,
  });

  await sendNotification(requestAccessToken(request) ?? "", {
    userId: access.userId,
    templateCode: "support.ticket.created",
    data: { reference: data.reference, status: data.status },
    channels: ["in_app"],
    priority: "normal",
    schoolId: access.school.id,
    schoolSlug: slug,
    actionUrl: `/${slug}/support`,
    actionLabel: "Voir le support",
  });

  const response = NextResponse.json({ ticket: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
