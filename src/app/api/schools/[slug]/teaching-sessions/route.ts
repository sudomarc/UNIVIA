import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  assignmentCoversDate,
  canManageSessions,
  checkSessionInput,
  checkSessionRecurrence,
  expandSessionRecurrence,
  findSessionConflict,
  type SessionSlot,
} from "@/lib/teaching-assignment";
import {
  authorizeAcademicRequestAny,
  readObjectBody,
  tenantJson,
  UUID_PATTERN,
} from "@/lib/academic-route-auth";

type Context = { params: Promise<{ slug: string }> };

const COLUMNS =
  "id,teaching_assignment_id,teacher_id,student_group_id,room,room_capacity,starts_at,ends_at,status,cancelled_at,cancel_reason,created_at,recurrence_key,recurrence_index,recurrence_rule";

const RECURRENCE_KEY_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;

function isMissingTable(code: string | undefined): boolean {
  // Table ou colonnes de récurrence absentes : migration non appliquée.
  return (
    code === "42P01" || code === "PGRST205" || code === "42703" || code === "PGRST204"
  );
}

/**
 * Séances datées (#182) — tenant-scopées, conflits serveur.
 * GET   : séances du tenant ; un enseignant ne voit que les siennes.
 * POST  : création par Direction/Admin/Scolarité depuis une affectation
 *         active couvrant la date ; enseignant et groupe dérivés de
 *         l'affectation, jamais du client. Conflit enseignant/groupe/
 *         salle/capacité détecté avant enregistrement, adjacence acceptée.
 *         Récurrence hebdomadaire bornée optionnelle : génération
 *         tout-ou-rien, idempotente par recurrence_key, chaque
 *         occurrence revérifiée (période d'affectation + conflits).
 * PATCH : annulation motivée d'une séance ou d'une occurrence, jamais
 *         de suppression.
 * Repli 503 tant que les migrations 20261227000037/39 ne sont pas appliquées.
 */
export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, [
    "academic_read",
    "teacher_workspace",
  ]);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, {
    max: 60,
    windowMs: 60_000,
    keyPrefix: "tenant:teaching-sessions",
  });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  let query = access.supabase
    .from("teaching_sessions")
    .select(COLUMNS)
    .eq("school_id", access.school.id)
    .order("starts_at", { ascending: true })
    .limit(500);
  if (access.role === "teacher") {
    if (!access.teacherId) return tenantJson(access, { teaching_sessions: [] });
    query = query.eq("teacher_id", access.teacherId);
  }
  const { data, error } = await query;
  if (error) {
    const missing = isMissingTable(error.code);
    return tenantJson(
      access,
      { error: missing ? "fonctionnalite_non_deployee" : "seances_indisponibles" },
      { status: missing ? 503 : 500 }
    );
  }
  return tenantJson(access, { teaching_sessions: data ?? [] });
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, ["academic_write"]);
  if (!auth.ok) return auth.response;
  const { access } = auth;
  if (!canManageSessions(access.role)) {
    return tenantJson(access, { error: "permission_seances_requise" }, { status: 403 });
  }

  const rl = applyRateLimit(request, {
    max: 20,
    windowMs: 60_000,
    keyPrefix: "tenant:teaching-sessions:create",
  });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  const assignmentId =
    typeof body.teaching_assignment_id === "string" ? body.teaching_assignment_id : "";
  if (!UUID_PATTERN.test(assignmentId)) {
    return tenantJson(access, { error: "affectation_invalide" }, { status: 400 });
  }
  const checked = checkSessionInput(body);
  if (!checked.ok) return tenantJson(access, { error: checked.error }, { status: 400 });
  const input = checked.value;

  const { data: assignment, error: assignmentError } = await access.supabase
    .from("teaching_assignments")
    .select("id,teacher_id,student_group_id,starts_on,ends_on,is_active,closed_at")
    .eq("id", assignmentId)
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (assignmentError) {
    const missing = assignmentError.code === "42703" || assignmentError.code === "PGRST204";
    return tenantJson(
      access,
      { error: missing ? "fonctionnalite_non_deployee" : "erreur_base" },
      { status: missing ? 503 : 500 }
    );
  }
  if (!assignment) {
    return tenantJson(access, { error: "affectation_introuvable" }, { status: 404 });
  }
  const sessionDate = input.starts_at.slice(0, 10);
  if (!assignmentCoversDate(assignment, sessionDate)) {
    return tenantJson(access, { error: "affectation_hors_periode" }, { status: 409 });
  }

  // Capacité : effectif du groupe compté côté serveur, jamais déclaré.
  let groupSize: number | null = null;
  if (assignment.student_group_id && input.room_capacity !== null) {
    const { count, error: countError } = await access.supabase
      .from("student_group_memberships")
      .select("id", { count: "exact", head: true })
      .eq("school_id", access.school.id)
      .eq("group_id", assignment.student_group_id);
    if (countError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    groupSize = count ?? 0;
  }

  // Récurrence hebdomadaire bornée : génération tout-ou-rien, idempotente.
  if (body.recurrence !== undefined && body.recurrence !== null) {
    if (typeof body.recurrence !== "object" || Array.isArray(body.recurrence)) {
      return tenantJson(access, { error: "recurrence_invalide" }, { status: 400 });
    }
    const rule = checkSessionRecurrence(
      body.recurrence as Record<string, unknown>
    );
    if (!rule.ok) return tenantJson(access, { error: rule.error }, { status: 400 });
    const recurrenceKey =
      typeof body.recurrence_key === "string" ? body.recurrence_key : "";
    if (!RECURRENCE_KEY_PATTERN.test(recurrenceKey)) {
      return tenantJson(access, { error: "recurrence_key_invalide" }, { status: 400 });
    }

    // Rejeu idempotent : même clé dans ce tenant = mêmes occurrences.
    const { data: replay, error: replayError } = await access.supabase
      .from("teaching_sessions")
      .select(COLUMNS)
      .eq("school_id", access.school.id)
      .eq("recurrence_key", recurrenceKey)
      .order("recurrence_index", { ascending: true });
    if (replayError) {
      const missing = isMissingTable(replayError.code);
      return tenantJson(
        access,
        { error: missing ? "fonctionnalite_non_deployee" : "erreur_base" },
        { status: missing ? 503 : 500 }
      );
    }
    if (replay && replay.length > 0) {
      const sameAssignment = replay.every(
        (row) => row.teaching_assignment_id === assignment.id
      );
      if (!sameAssignment) {
        return tenantJson(
          access,
          { error: "recurrence_key_conflit" },
          { status: 409 }
        );
      }
      return tenantJson(access, {
        teaching_sessions: replay,
        idempotent_replay: true,
      });
    }

    const occurrences = expandSessionRecurrence(input, rule.value);
    for (const occurrence of occurrences) {
      if (!assignmentCoversDate(assignment, occurrence.starts_at.slice(0, 10))) {
        return tenantJson(
          access,
          {
            error: "affectation_hors_periode",
            occurrence_starts_at: occurrence.starts_at,
          },
          { status: 409 }
        );
      }
    }

    const last = occurrences[occurrences.length - 1];
    const { data: existing, error: existingError } = await access.supabase
      .from("teaching_sessions")
      .select("id,teacher_id,student_group_id,room,starts_at,ends_at")
      .eq("school_id", access.school.id)
      .eq("status", "scheduled")
      .lt("starts_at", last.ends_at)
      .gt("ends_at", occurrences[0].starts_at)
      .limit(2000);
    if (existingError) {
      const missing = isMissingTable(existingError.code);
      return tenantJson(
        access,
        { error: missing ? "fonctionnalite_non_deployee" : "erreur_base" },
        { status: missing ? 503 : 500 }
      );
    }
    const existingSlots = (existing ?? []).map((row) => ({
      id: row.id as string,
      teacher_id: row.teacher_id as string,
      group_id: row.student_group_id as string | null,
      room: row.room as string | null,
      starts_at: row.starts_at as string,
      ends_at: row.ends_at as string,
    }));
    for (const occurrence of occurrences) {
      const conflict = findSessionConflict(
        {
          teacher_id: assignment.teacher_id,
          group_id: assignment.student_group_id,
          room: input.room,
          room_capacity: input.room_capacity,
          group_size: groupSize,
          starts_at: occurrence.starts_at,
          ends_at: occurrence.ends_at,
        },
        existingSlots
      );
      if (conflict) {
        return tenantJson(
          access,
          {
            error: conflict.message,
            conflict_kind: conflict.kind,
            occurrence_starts_at: occurrence.starts_at,
          },
          { status: 409 }
        );
      }
    }

    const { data, error } = await access.supabase
      .from("teaching_sessions")
      .insert(
        occurrences.map((occurrence) => ({
          school_id: access.school.id,
          teaching_assignment_id: assignment.id,
          teacher_id: assignment.teacher_id,
          student_group_id: assignment.student_group_id,
          room: input.room,
          room_capacity: input.room_capacity,
          starts_at: occurrence.starts_at,
          ends_at: occurrence.ends_at,
          created_by: access.userId,
          recurrence_key: recurrenceKey,
          recurrence_index: occurrence.index,
          recurrence_rule: rule.value,
        }))
      )
      .select(COLUMNS);
    if (error) {
      if (error.code === "23505") {
        // Course entre deux générations de même clé : relire le rejeu.
        const { data: raced } = await access.supabase
          .from("teaching_sessions")
          .select(COLUMNS)
          .eq("school_id", access.school.id)
          .eq("recurrence_key", recurrenceKey)
          .order("recurrence_index", { ascending: true });
        if (raced && raced.length > 0) {
          return tenantJson(access, {
            teaching_sessions: raced,
            idempotent_replay: true,
          });
        }
      }
      const missing = isMissingTable(error.code);
      return tenantJson(
        access,
        { error: missing ? "fonctionnalite_non_deployee" : "creation_seance_impossible" },
        { status: missing ? 503 : 500 }
      );
    }
    return tenantJson(
      access,
      { teaching_sessions: data ?? [], recurrence_rule: rule.value },
      { status: 201 }
    );
  }

  const candidate: SessionSlot = {
    teacher_id: assignment.teacher_id,
    group_id: assignment.student_group_id,
    room: input.room,
    room_capacity: input.room_capacity,
    group_size: groupSize,
    starts_at: input.starts_at,
    ends_at: input.ends_at,
  };

  const { data: existing, error: existingError } = await access.supabase
    .from("teaching_sessions")
    .select("id,teacher_id,student_group_id,room,starts_at,ends_at")
    .eq("school_id", access.school.id)
    .eq("status", "scheduled")
    .lt("starts_at", input.ends_at)
    .gt("ends_at", input.starts_at)
    .limit(500);
  if (existingError) {
    const missing = isMissingTable(existingError.code);
    return tenantJson(
      access,
      { error: missing ? "fonctionnalite_non_deployee" : "erreur_base" },
      { status: missing ? 503 : 500 }
    );
  }
  const conflict = findSessionConflict(
    candidate,
    (existing ?? []).map((row) => ({
      id: row.id as string,
      teacher_id: row.teacher_id as string,
      group_id: row.student_group_id as string | null,
      room: row.room as string | null,
      starts_at: row.starts_at as string,
      ends_at: row.ends_at as string,
    }))
  );
  if (conflict) {
    return tenantJson(
      access,
      { error: conflict.message, conflict_kind: conflict.kind },
      { status: 409 }
    );
  }

  const { data, error } = await access.supabase
    .from("teaching_sessions")
    .insert({
      school_id: access.school.id,
      teaching_assignment_id: assignment.id,
      teacher_id: assignment.teacher_id,
      student_group_id: assignment.student_group_id,
      room: input.room,
      room_capacity: input.room_capacity,
      starts_at: input.starts_at,
      ends_at: input.ends_at,
      created_by: access.userId,
    })
    .select(COLUMNS)
    .single();
  if (error) {
    const missing = isMissingTable(error.code);
    return tenantJson(
      access,
      { error: missing ? "fonctionnalite_non_deployee" : "creation_seance_impossible" },
      { status: missing ? 503 : 500 }
    );
  }
  return tenantJson(access, { teaching_session: data }, { status: 201 });
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, ["academic_write"]);
  if (!auth.ok) return auth.response;
  const { access } = auth;
  if (!canManageSessions(access.role)) {
    return tenantJson(access, { error: "permission_seances_requise" }, { status: 403 });
  }

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });
  const id = typeof body.id === "string" ? body.id : "";
  const reason = typeof body.cancel_reason === "string" ? body.cancel_reason.trim() : "";
  if (!UUID_PATTERN.test(id) || body.action !== "cancel") {
    return tenantJson(access, { error: "action_invalide" }, { status: 400 });
  }
  if (reason.length < 3 || reason.length > 500) {
    return tenantJson(access, { error: "motif_requis" }, { status: 400 });
  }

  const { data, error } = await access.supabase
    .from("teaching_sessions")
    .update({
      status: "cancelled",
      cancelled_at: new Date().toISOString(),
      cancelled_by: access.userId,
      cancel_reason: reason,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("school_id", access.school.id)
    .eq("status", "scheduled")
    .select(COLUMNS)
    .maybeSingle();
  if (error) {
    const missing = isMissingTable(error.code);
    return tenantJson(
      access,
      { error: missing ? "fonctionnalite_non_deployee" : "annulation_impossible" },
      { status: missing ? 503 : 500 }
    );
  }
  if (!data) return tenantJson(access, { error: "seance_introuvable" }, { status: 404 });
  return tenantJson(access, { teaching_session: data });
}
