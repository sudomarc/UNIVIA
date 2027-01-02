/**
 * Interception locale des appels /api/* de la démo parité app.
 *
 * Les workspaces réels de l'application appellent /api/* via fetch ;
 * en démo, window.fetch est remplacé (DemoApp) et chaque appel /api/*
 * est répondu ici, depuis l'état fictif partagé — jamais de réseau,
 * jamais Production. Les mutations modifient l'état, donc l'action
 * d'un rôle est visible par les autres rôles du sélecteur.
 *
 * Les contrats (chemins, corps, réponses) reprennent ceux des routes
 * réelles et des composants consommateurs.
 */
import {
  ACTION_REQUEST_CATALOG,
  READ_ONLY_ERROR,
  checkActionDecision,
  checkActionRequestInput,
  inboxForRole,
  isActionRequestType,
  isReadOnlyActor,
  myRequests,
  type ActionRequestRow,
} from "./action-requests.ts";
import {
  buildDemoSettingsHubData,
  DEMO_ACTORS,
  DEMO_SCHOOL_NAME,
  DEMO_SLUG,
  DEMO_STUDENT_ID,
  DEMO_TEACHER_ID,
  className,
  demoCollected,
  demoExpensesTotal,
  nextDemoId,
  studentName,
  type DemoActor,
  type DemoState,
  type Row,
} from "./demo-app-store.ts";
import { roleCanAccess, type SchoolRole } from "./school-permissions.ts";
import {
  SUPPORTED_CURRENCIES,
  SUPPORTED_LOCALES,
  SUPPORTED_TIMEZONES,
} from "./localization.ts";
import {
  CATEGORIES_DEPENSE,
  accountingReportPrintLines,
  buildAccountingReport,
  buildAccountingReportCsv,
  parseAccountingReportFilters,
  validateDepense,
  type CategorieDepense,
} from "./comptabilite.ts";
import { buildObligations } from "./overdue.ts";
import {
  checkScholarshipModification,
  parseScholarshipDecision,
  parseScholarshipModification,
} from "./scholarship.ts";
import {
  buildInstallmentPlan,
  installmentRemainingGnf,
  parseInstallmentPlanChange,
} from "./payment-method.ts";
import {
  checkCorrectionValidation,
  checkPostPublicationCorrection,
} from "./grade-lifecycle.ts";
import { buildTranscript } from "./transcript.ts";
import { evaluateQuota, quotaAlerts, storageGbFromBytes } from "./quotas.ts";
import { formatBulletinLines, rankResults } from "./result-ranking.ts";
import {
  checkCashClosureInput,
  closureDiscrepancy,
  summarizeCashClosure,
} from "./cash-closure.ts";

export type DemoApiResult = {
  status: number;
  json?: unknown;
  text?: string;
  contentType?: string;
};

type Body = Record<string, unknown>;

const ok = (json: unknown, status = 200): DemoApiResult => ({ status, json });
const fail = (error: string, status = 400): DemoApiResult => ({ status, json: { error } });

function nowIso(state: DemoState): string {
  return `${state.today}T12:00:00.000Z`;
}

function notify(
  state: DemoState,
  recipientUserId: string,
  title: string,
  body: string,
  actionUrl: string
): void {
  state.notifications.unshift({
    id: nextDemoId(state, "demo1-notif"),
    recipient_user_id: recipientUserId,
    template_code: "demo",
    title,
    body,
    channel: "in_app",
    priority: "normal",
    status: "unread",
    data: null,
    action_url: actionUrl,
    action_label: "Ouvrir",
    thread_id: null,
    sent_at: nowIso(state),
    read_at: null,
    created_at: nowIso(state),
  });
}

function notifyRole(state: DemoState, role: DemoActor, title: string, body: string, actionUrl: string): void {
  notify(state, DEMO_ACTORS[role].userId, title, body, actionUrl);
}

function logActivity(state: DemoState, actor: DemoActor, action: string, table: string, id: string): void {
  state.activity.unshift({
    id: nextDemoId(state, "demo1-activity"),
    actor_role: actor,
    action,
    entity_table: table,
    entity_id: id,
    created_at: nowIso(state),
  });
}

function paginate<T>(rows: T[], params: URLSearchParams): { page: T[]; total: number; pageNumber: number } {
  const pageNumber = Math.max(1, Number(params.get("page") ?? 1) || 1);
  const perPage = Math.min(200, Math.max(1, Number(params.get("perPage") ?? 25) || 25));
  return {
    page: rows.slice((pageNumber - 1) * perPage, pageNumber * perPage),
    total: rows.length,
    pageNumber,
  };
}

function applicationListItem(state: DemoState, app: Row): Row {
  const program = state.programs.find((item) => item.id === app.program_id);
  const year = state.academicYears.find((item) => item.id === "demo1-year-2026");
  return {
    ...app,
    candidate: app.candidate,
    program: program ? { id: program.id, name: program.name, code: program.code } : null,
    academic_year: year ? { id: year.id, label: year.label } : null,
  };
}

function applicationDetail(state: DemoState, app: Row): Row {
  const program = state.programs.find((item) => item.id === app.program_id);
  const entry = state.catalogue.find((item) => item.id === app.admission_program_id);
  const year = state.academicYears[0];
  return {
    ...app,
    candidates: app.candidate,
    admission_programs: {
      application_fee_gnf: Number(entry?.application_fee_gnf ?? 0),
      required_documents: entry?.required_documents ?? [],
      programs: program
        ? { id: program.id, name: program.name, code: program.code, degree_type: program.degree_type }
        : null,
      academic_years: year ? { id: year.id, label: year.label } : null,
    },
  };
}

/** Effets croisés d'une demande approuvée, visibles par les autres rôles. */
function applyApprovedRequest(state: DemoState, request: Row): void {
  const amount = Number(request.amount_gnf ?? 0);
  if ((request.type === "scholarship_approval" || request.type === "fee_discount") && amount > 0) {
    state.scholarships.unshift({
      id: nextDemoId(state, "demo1-scholarship"),
      kind: request.type === "scholarship_approval" ? "bourse" : "reduction",
      status: "active",
      revision: 1,
      supersedes_id: null,
      superseded_by_id: null,
      modification_reason: null,
      reason: String(request.title ?? "Décision Direction (démo)"),
      student_id: request.student_id ?? null,
      amount_gnf: amount,
      created_at: nowIso(state),
    });
    if (request.student_id) {
      notifyRole(state, "student", "Décision de la Direction", `${String(request.title)} : approuvée (démo).`, `/${DEMO_SLUG}/student-portal`);
    }
  }
  if (request.type === "expense_approval" && amount > 0) {
    state.expenses.unshift({
      id: nextDemoId(state, "demo1-expense"),
      libelle: String(request.title ?? "Dépense approuvée (démo)"),
      categorie: "autre",
      montant_gnf: amount,
      date_depense: state.today,
      note: "Approuvée par la Direction (démo)",
    });
  }
  if (request.type === "application_fee_declaration" && amount > 0) {
    logActivity(state, "accountant", "UPDATE", "payments", String(request.id));
  }
}

function handleActionRequests(
  state: DemoState,
  actor: DemoActor,
  method: string,
  body: Body
): DemoApiResult {
  const userId = DEMO_ACTORS[actor].userId;
  if (method === "GET") {
    const rows = state.actionRequests as unknown as ActionRequestRow[];
    const inbox =
      actor === "student" || actor === "guardian" || actor === "candidate"
        ? []
        : inboxForRole(rows, actor as SchoolRole);
    return ok({ inbox, mine: myRequests(rows, userId) });
  }
  if (method === "POST") {
    const checked = checkActionRequestInput(body, actor);
    if (!checked.ok) return fail(checked.error, checked.status);
    const existing = state.actionRequests.find(
      (item) => item.requester_user_id === userId && item.idempotency_key === checked.input.idempotencyKey
    );
    if (existing) return ok({ request: existing, replayed: true });
    const request: Row = {
      id: nextDemoId(state, "demo1-action"),
      school_id: "demo1-school",
      type: checked.input.type,
      status: "pending",
      requester_user_id: userId,
      requester_role: actor,
      handler_role: checked.handler,
      student_id: typeof body.student_id === "string" ? body.student_id : null,
      title: checked.input.title,
      details: checked.input.details,
      amount_gnf: checked.input.amountGnf,
      attachment_ref: checked.input.attachmentRef,
      idempotency_key: checked.input.idempotencyKey,
      decision_reason: null,
      decided_by: null,
      decided_at: null,
      created_at: nowIso(state),
      updated_at: nowIso(state),
    };
    state.actionRequests.unshift(request);
    notifyRole(
      state,
      checked.handler,
      ACTION_REQUEST_CATALOG[checked.input.type].label,
      `${checked.input.title} — en attente dans votre boîte d'actions (démo).`,
      `/${DEMO_SLUG}/dashboard`
    );
    return ok({ request }, 201);
  }
  if (method === "PATCH" && Array.isArray(body.request_ids)) {
    // Action de masse (#589), parité app : ligne par ligne, plafond 50.
    const ids = [...new Set(body.request_ids.filter((id): id is string => typeof id === "string"))];
    if (ids.length === 0 || ids.length > 50) return fail("lot_invalide");
    if (body.decision === "cancelled") return fail("annulation_individuelle_uniquement");
    const results = ids.map((id) => {
      const line = handleActionRequests(state, actor, "PATCH", {
        request_id: id,
        decision: body.decision,
        reason: body.reason,
      });
      const payload = line.json as { request?: { status?: string }; error?: string } | undefined;
      return line.status < 300
        ? { id, ok: true, status: payload?.request?.status }
        : { id, ok: false, error: payload?.error ?? "erreur" };
    });
    return ok({ results });
  }
  if (method === "PATCH") {
    const request = state.actionRequests.find((item) => item.id === body.request_id);
    if (!request) return fail("demande_introuvable", 404);
    const checked = checkActionDecision({
      request: request as unknown as Pick<ActionRequestRow, "status" | "handler_role" | "requester_user_id">,
      actorUserId: userId,
      actorRole: actor,
      decision: body.decision,
      reason: body.reason,
    });
    if (!checked.ok) return fail(checked.error, checked.status);
    request.status = checked.to;
    request.decision_reason = checked.reason;
    request.updated_at = nowIso(state);
    if (["approved", "rejected", "completed"].includes(checked.to)) {
      request.decided_by = userId;
      request.decided_at = nowIso(state);
    }
    if (checked.to === "approved") applyApprovedRequest(state, request);
    if (String(request.requester_user_id) !== userId) {
      const label = isActionRequestType(request.type)
        ? ACTION_REQUEST_CATALOG[request.type].label
        : "Demande";
      notify(
        state,
        String(request.requester_user_id),
        `${label} : ${checked.to === "approved" ? "approuvée" : checked.to === "rejected" ? "refusée" : "mise à jour"}`,
        `${String(request.title)}${checked.reason ? ` — ${checked.reason}` : ""} (démo)`,
        `/${DEMO_SLUG}/dashboard`
      );
    }
    logActivity(state, actor, "UPDATE", "applications", String(request.id));
    return ok({ request });
  }
  return fail("methode_non_autorisee", 405);
}

const COLLECTION_KEYS: Record<string, { key: string; singular: string }> = {
  faculties: { key: "faculties", singular: "faculty" },
  departments: { key: "departments", singular: "department" },
  "lmd-levels": { key: "lmd_levels", singular: "lmd_level" },
  programs: { key: "programs", singular: "program" },
  "academic-years": { key: "academic_years", singular: "academic_year" },
  "academic-cycles": { key: "academic_cycles", singular: "academic_cycle" },
  "academic-levels": { key: "academic_levels", singular: "academic_level" },
  semesters: { key: "semesters", singular: "semester" },
  "academic-periods": { key: "academic_periods", singular: "academic_period" },
  "student-groups": { key: "student_groups", singular: "student_group" },
  "teaching-assignments": { key: "teaching_assignments", singular: "teaching_assignment" },
  "curriculum-versions": { key: "curriculum_versions", singular: "curriculum_version" },
  ues: { key: "ues", singular: "ue" },
  "academic-rules": { key: "academic_rules", singular: "academic_rule" },
  "assessment-components": { key: "assessment_components", singular: "assessment_component" },
};

export function handleDemoApi(
  state: DemoState,
  actor: DemoActor,
  method: string,
  rawUrl: string,
  body: Body = {}
): DemoApiResult {
  const url = new URL(rawUrl, "http://demo.local");
  const path = url.pathname.replace(/^\/api\//, "");
  const params = url.searchParams;
  const userId = DEMO_ACTORS[actor].userId;
  const segments = path.split("/").filter(Boolean).map(decodeURIComponent);

  // Lecture seule étudiant/parent (décision 2026-12-23) : aucune
  // écriture métier en démo non plus. Seuls le compte personnel
  // (notifications lues/préférences, mot de passe, déconnexion)
  // reste modifiable, comme dans l'application réelle.
  if (
    isReadOnlyActor(actor) &&
    method !== "GET" &&
    path !== "notifications" &&
    path !== "notifications/preferences" &&
    path !== "auth/logout" &&
    path !== "auth/password"
  ) {
    return fail(READ_ONLY_ERROR, 403);
  }

  // --- Auth / notifications globales -------------------------------------
  if (path === "auth/logout") return ok({ ok: true });
  if (path === "auth/password") {
    if (actor === "student" || actor === "guardian" || actor === "candidate") {
      return fail("permission_refusee", 403);
    }
    return ok({ ok: true });
  }
  if (path === "notifications") {
    if (method === "GET") {
      const mine = state.notifications.filter((item) => item.recipient_user_id === userId);
      const limit = Math.max(1, Number(params.get("limit") ?? 20) || 20);
      const offset = Math.max(0, Number(params.get("offset") ?? 0) || 0);
      return ok({ notifications: mine.slice(offset, offset + limit), total: mine.length });
    }
    if (method === "PATCH") {
      const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
      for (const item of state.notifications) {
        if (item.recipient_user_id === userId && ids.includes(String(item.id))) {
          item.status = body.action === "archive" ? "archived" : "read";
          item.read_at = nowIso(state);
        }
      }
      return ok({ ok: true });
    }
  }
  if (path === "notifications/preferences") {
    const defaults: Row = {
      id: `prefs-${userId}`,
      user_id: userId,
      school_id: "demo1-school",
      in_app_enabled: true,
      email_enabled: true,
      push_enabled: false,
      sms_enabled: false,
      category_preferences: {},
      quiet_hours_start: null,
      quiet_hours_end: null,
      digest_frequency: "none",
    };
    if (method === "GET") {
      return ok({ preferences: state.notificationPreferences[userId] ?? defaults });
    }
    if (method === "PATCH") {
      state.notificationPreferences[userId] = {
        ...(state.notificationPreferences[userId] ?? defaults),
        ...body,
      };
      return ok({ preferences: state.notificationPreferences[userId] });
    }
  }

  // --- Portail candidat ----------------------------------------------------
  if (path === "admissions/programs" && method === "GET") {
    const programs = state.catalogue
      .filter((entry) => entry.etat === "ouvert")
      .map((entry) => {
        const program = state.programs.find((item) => item.id === entry.program_id);
        const year = state.academicYears[0];
        return {
          id: entry.id,
          school: { id: "demo1-school", name: DEMO_SCHOOL_NAME, slug: DEMO_SLUG },
          program: program
            ? { id: program.id, name: program.name, code: program.code, degree_type: program.degree_type }
            : null,
          academic_year: year ? { id: year.id, label: year.label } : null,
          application_opens_at: entry.application_opens_at,
          application_closes_at: entry.application_closes_at,
          required_documents: entry.required_documents,
          prerequisites: entry.prerequisites,
        };
      });
    return ok({ programs });
  }
  if (path.startsWith("admissions/candidates/")) {
    const candidate = {
      id: DEMO_ACTORS.candidate.userId,
      email: DEMO_ACTORS.candidate.email,
      full_name: DEMO_ACTORS.candidate.name,
      phone: null,
    };
    if (path === "admissions/candidates/auth/session") {
      return ok({ authenticated: true, candidate });
    }
    if (path === "admissions/candidates/auth/login") return ok({ ok: true, candidate });
    if (path === "admissions/candidates/auth/register") {
      return ok({ ok: true, email_verification_required: false });
    }
    if (path === "admissions/candidates/auth/logout") return ok({ ok: true });
    if (path === "admissions/candidates/me/notifications") {
      if (method === "PATCH") {
        for (const item of state.candidateNotifications) item.is_read = true;
        return ok({ ok: true });
      }
      return ok({ notifications: state.candidateNotifications });
    }
    if (path === "admissions/candidates/me/applications") {
      if (method === "GET") {
        const mine = state.applications.filter((app) => app.candidate_id === candidate.id);
        return ok({ applications: mine.map((app) => applicationListItem(state, app)) });
      }
      if (method === "POST") {
        const entry = state.catalogue.find((item) => item.id === body.admission_program_id);
        if (!entry) return fail("programme_introuvable", 404);
        const app: Row = {
          id: nextDemoId(state, "demo1-application"),
          reference: `CAND-DEMO-${String(state.seq).slice(-3)}`,
          status: "draft",
          candidate_id: candidate.id,
          candidate: { ...candidate, date_of_birth: null, nationality: "Guinéenne" },
          candidates: { ...candidate, date_of_birth: null, nationality: "Guinéenne" },
          admission_program_id: entry.id,
          program_id: entry.program_id,
          form_data: (body.form_data as Body) ?? {},
          admin_notes: null,
          decision_reason: null,
          submitted_at: null,
          reviewed_at: null,
          decided_at: null,
          converted_at: null,
          additional_docs_deadline: null,
          application_documents: [],
          application_events: [
            { id: nextDemoId(state, "demo1-appevent"), event_type: "created", actor_id: candidate.id, actor_role: "candidate", reason: null, description: "Candidature créée (démo)", created_at: nowIso(state) },
          ],
        };
        state.applications.unshift(app);
        return ok({ application: { id: app.id, reference: app.reference } }, 201);
      }
    }
    const appMatch = path.match(/^admissions\/candidates\/me\/applications\/([^/]+)$/);
    if (appMatch) {
      const app = state.applications.find((item) => item.id === appMatch[1]);
      if (!app) return fail("candidature_introuvable", 404);
      if (method === "GET") return ok({ application: applicationDetail(state, app) });
      if (method === "PATCH" && body.submit) {
        app.status = "submitted";
        app.submitted_at = nowIso(state);
        (app.application_events as Row[]).unshift({
          id: nextDemoId(state, "demo1-appevent"), event_type: "submitted", actor_id: candidate.id,
          actor_role: "candidate", reason: null, description: "Dossier soumis (démo)", created_at: nowIso(state),
        });
        notifyRole(state, "admissions", "Nouvelle candidature", `${String(app.reference)} vient d'être soumise (démo).`, `/${DEMO_SLUG}/admissions`);
        return ok({ application: applicationDetail(state, app) });
      }
      if (method === "DELETE") {
        app.status = "withdrawn";
        return ok({ ok: true });
      }
    }
    if (path === "admissions/candidates/me/documents" && method === "POST") {
      const app = state.applications.find((item) => item.id === body.application_id);
      if (!app) return fail("candidature_introuvable", 404);
      (app.application_documents as Row[]).push({
        id: nextDemoId(state, "demo1-appdoc"),
        application_id: app.id,
        document_type: String(body.document_type ?? "document"),
        file_name: String(body.file_name ?? "piece-demo.pdf"),
        file_size: Number(body.file_size ?? 100000),
        mime_type: String(body.mime_type ?? "application/pdf"),
        uploaded_at: nowIso(state),
        verified: false,
        verification_status: "pending",
        rejection_reason: null,
      });
      return ok({ ok: true }, 201);
    }
    const docMatch = path.match(/^admissions\/candidates\/me\/documents\/([^/]+)(\/download)?$/);
    if (docMatch) {
      if (docMatch[2]) return ok({ url: "data:text/plain,Document%20de%20d%C3%A9monstration" });
      for (const app of state.applications) {
        app.application_documents = (app.application_documents as Row[]).filter(
          (doc) => doc.id !== docMatch[1]
        );
      }
      return ok({ ok: true });
    }
    return fail("route_demo_introuvable", 404);
  }

  // --- Tenant /api/schools/{slug}/... --------------------------------------
  if (segments[0] !== "schools" || segments[1] !== DEMO_SLUG) {
    return fail("route_demo_introuvable", 404);
  }
  const rest = segments.slice(2);
  const head = rest[0] ?? "";

  if (head === "action-requests") return handleActionRequests(state, actor, method, body);
  if (head === "student-actions" && method === "GET") {
    const rows = state.actionRequests.filter(
      (item) => item.requester_user_id === DEMO_ACTORS.student.userId
    );
    return ok({ requests: rows });
  }

  if (head === "search" && method === "GET") {
    const q = (params.get("q") ?? "").toLocaleLowerCase("fr");
    const results: Row[] = [];
    for (const student of state.students) {
      const label = [student.prenom, student.nom].filter(Boolean).join(" ");
      if (label.toLocaleLowerCase("fr").includes(q) || String(student.matricule).toLocaleLowerCase("fr").includes(q)) {
        results.push({ id: student.id, kind: "Étudiant", label, detail: `${String(student.matricule)} · ${className(state, student.classe_id)}`, href: `/${DEMO_SLUG}/qr?eleve=${encodeURIComponent(String(student.id))}` });
      }
    }
    for (const classe of state.classes) {
      if (String(classe.nom).toLocaleLowerCase("fr").includes(q)) {
        results.push({ id: classe.id, kind: "Classe", label: String(classe.nom), detail: String(classe.niveau ?? ""), href: `/${DEMO_SLUG}/classes` });
      }
    }
    for (const course of state.courses) {
      if (String(course.nom).toLocaleLowerCase("fr").includes(q)) {
        results.push({ id: course.id, kind: "Cours", label: String(course.nom), detail: className(state, course.classe_id), href: `/${DEMO_SLUG}/classes` });
      }
    }
    for (const teacher of state.teachers) {
      const label = [teacher.prenom, teacher.nom].filter(Boolean).join(" ");
      if (label.toLocaleLowerCase("fr").includes(q)) {
        results.push({ id: teacher.id, kind: "Enseignant", label, detail: String(teacher.email ?? ""), href: `/${DEMO_SLUG}/classes` });
      }
    }
    return ok({ query: params.get("q") ?? "", results: results.slice(0, 12) });
  }

  if (head === "overview" && method === "GET") {
    const role = actor as SchoolRole;
    return ok({
      school: { name: DEMO_SCHOOL_NAME, slug: DEMO_SLUG, isDemo: true },
      role: actor,
      capabilities: {
        academicWrite: roleCanAccess(role, "academic_write"),
        financeRead: roleCanAccess(role, "finance_read"),
        teacherWorkspace: roleCanAccess(role, "teacher_workspace"),
      },
      metrics: { students: state.students.filter((s) => !s.archived_at).length, classes: state.classes.length, teachers: state.teachers.length },
      finance: { collected: demoCollected(state), expenses: demoExpensesTotal(state), paymentsCount: state.payments.length },
    });
  }

  if (head === "students") {
    if (rest[1] === "import" && method === "POST") {
      const rows = Array.isArray(body.rows) ? (body.rows as Body[]) : [];
      if (body.mode === "preview") {
        return ok({ total: rows.length, validRows: rows.length, errors: [] });
      }
      const matricules: string[] = [];
      for (const row of rows) {
        const matricule = `D1-26-${String(state.students.length + 1).padStart(3, "0")}`;
        matricules.push(matricule);
        state.students.push({
          id: nextDemoId(state, "demo1-student"),
          nom: String(row.nom ?? "Élève"),
          prenom: (row.prenom as string) ?? null,
          code_qr: `DEMO-QR-${matricule}`,
          matricule,
          classe_id: String(row.classe_id ?? state.classes[0].id),
          email: (row.email as string) ?? null,
          telephone: (row.telephone as string) ?? null,
          archived_at: null,
          created_at: nowIso(state),
          photo_url: null,
        });
      }
      return ok({ imported: rows.length, matricules, errors: [] });
    }
    if (rest.length === 1) {
      if (method === "GET") {
        // Parité app : enseignant scopé aux classes de ses cours,
        // agent de pointage au roster sans code_qr (en démo, ses
        // cours sont ceux affichés dans Présences : tous).
        const scoped = actor === "teacher" || actor === "attendance_agent";
        if (scoped && params.get("archived") === "1") {
          return fail("permission_scolarite_requise", 403);
        }
        let rows = state.students.slice();
        if (actor === "teacher") {
          const classIds = new Set(
            state.courses
              .filter((course) => course.teacher_id === DEMO_TEACHER_ID && !course.archived_at)
              .map((course) => String(course.classe_id))
          );
          rows = rows.filter((student) => classIds.has(String(student.classe_id)));
        }
        const archived = params.get("archived") === "1";
        rows = rows.filter((student) => (archived ? Boolean(student.archived_at) : !student.archived_at));
        const classe = params.get("classe");
        if (classe) rows = rows.filter((student) => student.classe_id === classe);
        const q = (params.get("q") ?? "").toLocaleLowerCase("fr");
        if (q) {
          rows = rows.filter((student) =>
            [student.prenom, student.nom, student.matricule].join(" ").toLocaleLowerCase("fr").includes(q)
          );
        }
        if (scoped) {
          rows = rows.map((student) => {
            const { code_qr: _codeQr, email: _email, telephone: _telephone, ...restRow } = student;
            void _codeQr; void _email; void _telephone;
            return restRow;
          });
        }
        const { page, total, pageNumber } = paginate(rows, params);
        return ok({ students: page, total, page: pageNumber });
      }
      if (method === "POST") {
        const matricule = `D1-26-${String(state.students.length + 1).padStart(3, "0")}`;
        const student: Row = {
          id: nextDemoId(state, "demo1-student"),
          nom: String(body.nom ?? "Élève"),
          prenom: (body.prenom as string) ?? null,
          code_qr: `DEMO-QR-${matricule}`,
          matricule,
          classe_id: String(body.classe_id ?? state.classes[0].id),
          email: (body.email as string) ?? null,
          telephone: (body.telephone as string) ?? null,
          archived_at: null,
          created_at: nowIso(state),
          photo_url: null,
        };
        state.students.push(student);
        logActivity(state, actor, "INSERT", "students", student.id);
        return ok({ student }, 201);
      }
    }
    const student = state.students.find((item) => item.id === rest[1]);
    if (!student) return fail("eleve_introuvable", 404);
    if (rest[2] === "qr" && rest[3] === "rotate" && method === "POST") {
      student.code_qr = `DEMO-QR-${String(student.matricule)}-R${state.seq + 1}`;
      state.seq += 1;
      return ok({ student });
    }
    if (method === "GET") return ok({ student });
    if (method === "PATCH") {
      if (typeof body.archived === "boolean") {
        student.archived_at = body.archived ? nowIso(state) : null;
      }
      for (const key of ["nom", "prenom", "classe_id", "email", "telephone"]) {
        if (key in body) student[key] = body[key];
      }
      return ok({ student });
    }
    if (method === "DELETE") {
      state.students = state.students.filter((item) => item.id !== student.id);
      return ok({ ok: true });
    }
  }

  // Paie enseignants (démo) : mêmes formes que l'API réelle, heures
  // déduites des cours fictifs de chaque enseignant.
  if (head === "teachers" && rest[1] === "payroll") {
    if (!["director", "admin", "accountant"].includes(actor)) {
      return fail("role_non_habilite", 403);
    }
    const finalizedMonths = (state.collections["teacher-payrolls"] ??= []);
    if (rest[2] === "scan" && method === "POST") {
      if (actor !== "director" && actor !== "admin") {
        return fail("permission_scan_enseignant_requise", 403);
      }
      return ok({ ok: true }, 201);
    }
    if (method === "POST") {
      const month = String(body.month ?? "");
      if (!finalizedMonths.some((row) => row.month === month)) {
        finalizedMonths.push({ id: nextDemoId(state, "demo1-payroll"), month });
      }
      return ok({ ok: true, month, finalized: true });
    }
    if (method === "GET") {
      const month = params.get("month") ?? state.today.slice(0, 7);
      const rows = state.teachers.map((teacher) => {
        const courseCount = state.courses.filter(
          (course) => course.teacher_id === teacher.id
        ).length;
        const totalHours = courseCount * 8;
        const rate = Number(teacher.hourly_rate_gnf ?? 50000);
        return {
          teacher_id: teacher.id,
          teacher_name: [teacher.prenom, teacher.nom].filter(Boolean).join(" "),
          total_hours: totalHours,
          hourly_rate_gnf: rate,
          salary_gnf: totalHours * rate,
        };
      });
      return ok({
        month,
        finalized: finalizedMonths.some((row) => row.month === month),
        rows,
      });
    }
  }

  if (head === "rooms" && method === "POST") {
    const room: Row = { id: nextDemoId(state, "demo1-room"), ...body };
    (state.collections["rooms"] ??= []).push(room);
    return ok({ room }, 201);
  }

  if (head === "classes" || head === "teachers" || head === "courses") {
    const collection = head === "classes" ? state.classes : head === "teachers" ? state.teachers : state.courses;
    if (method === "GET" && rest.length === 1) {
      // Cours archivés (suppression douce de l'emploi du temps)
      // hors liste, comme la route réelle.
      const rows = head === "courses"
        ? collection.filter((course) => !course.archived_at)
        : collection;
      return ok({ [head]: rows });
    }
    // Emploi du temps démo : édition et suppression d'un créneau
    // (PATCH, archivage doux { archived: true }, DELETE), mêmes
    // contrats que /courses/[courseId] réel.
    if (head === "courses" && rest[1] && method === "GET") {
      const course = state.courses.find((item) => item.id === rest[1]);
      if (!course) return fail("cours_introuvable", 404);
      return ok({ course: { ...course, enseignant: null } });
    }
    if (head === "courses" && rest[1] && (method === "PATCH" || method === "DELETE")) {
      if (!roleCanAccess(actor as SchoolRole, "academic_write")) {
        return fail("permission_requise", 403);
      }
      const course = state.courses.find((item) => item.id === rest[1]);
      if (!course) return fail("cours_introuvable", 404);
      if (method === "DELETE") {
        state.courses = state.courses.filter((item) => item.id !== course.id);
        logActivity(state, actor, "DELETE", "courses", course.id);
        return ok({ ok: true });
      }
      if (body.archived === true) {
        course.archived_at = nowIso(state);
        logActivity(state, actor, "UPDATE", "courses", course.id);
        return ok({ course: { ...course, enseignant: null } });
      }
      for (const key of ["nom", "classe_id", "jour_semaine", "heure_debut", "heure_fin", "salle", "teacher_id"]) {
        if (key in body) course[key] = body[key];
      }
      logActivity(state, actor, "UPDATE", "courses", course.id);
      return ok({
        course: {
          ...course,
          heure_debut: String(course.heure_debut).slice(0, 5),
          heure_fin: String(course.heure_fin).slice(0, 5),
          enseignant: null,
        },
      });
    }
    if (method === "POST") {
      const row: Row = { id: nextDemoId(state, `demo1-${head.slice(0, -1)}`), ...body };
      if (head === "classes") row.archived_at = null;
      collection.push(row);
      const singular = head === "classes" ? "classroom" : head === "teachers" ? "teacher" : "course";
      logActivity(state, actor, "INSERT", head, row.id);
      return ok({ [singular]: row }, 201);
    }
  }

  if (head === "attendance") {
    if (rest[1] === "export" && method === "GET") {
      const date = params.get("date") ?? state.today;
      const lines = ["date,etudiant,cours,statut"];
      for (const entry of state.attendance) {
        if (String(entry.scanned_at).startsWith(date)) {
          const course = state.courses.find((item) => item.id === entry.course_id);
          lines.push(`${date},${studentName(state, entry.student_id)},${String(course?.nom ?? "")},${String(entry.statut)}`);
        }
      }
      return { status: 200, text: lines.join("\n"), contentType: "text/csv" };
    }
    if (method === "GET") {
      const date = params.get("date");
      const cours = params.get("cours");
      let rows = state.attendance.slice();
      // Parité app : l'enseignant ne voit que ses cours.
      if (actor === "teacher") {
        const ownCourseIds = new Set(
          state.courses
            .filter((course) => course.teacher_id === DEMO_TEACHER_ID)
            .map((course) => course.id)
        );
        rows = rows.filter((entry) => ownCourseIds.has(String(entry.course_id)));
      }
      if (date) rows = rows.filter((entry) => String(entry.scanned_at).startsWith(date));
      if (cours) rows = rows.filter((entry) => entry.course_id === cours);
      const eleve = params.get("eleve");
      if (eleve) rows = rows.filter((entry) => entry.student_id === eleve);
      const { page, total } = paginate(rows, params);
      return ok({ attendances: page, total });
    }
    if (method === "POST") {
      const entry: Row = {
        id: nextDemoId(state, "demo1-attendance"),
        student_id: String(body.student_id ?? ""),
        course_id: String(body.course_id ?? ""),
        scanned_at: `${String(body.date ?? state.today)}T${String(body.heure ?? "08:00")}:00.000Z`,
        statut: String(body.statut ?? "present"),
        motif: (body.motif as string) ?? null,
        source: "manual",
      };
      const existing = state.attendance.findIndex(
        (item) =>
          item.student_id === entry.student_id &&
          item.course_id === entry.course_id &&
          String(item.scanned_at).startsWith(String(body.date ?? state.today))
      );
      if (existing >= 0) state.attendance[existing] = { ...state.attendance[existing], ...entry, id: state.attendance[existing].id };
      else state.attendance.unshift(entry);
      return ok({ attendance: entry }, 201);
    }
  }

  if (head === "members") {
    if (actor !== "director" && actor !== "admin") return fail("permission_refusee", 403);
    if (method === "GET") {
      return ok({ members: state.members, teachers: state.teachers, current_user_id: userId });
    }
    if (method === "POST") {
      const member: Row = {
        id: nextDemoId(state, "member"),
        user_id: nextDemoId(state, "demo1-user"),
        email: String(body.email ?? ""),
        full_name: String(body.full_name ?? ""),
        role: String(body.role ?? "accountant"),
        status: "active",
        teacher_id: (body.teacher_id as string) ?? null,
        created_at: nowIso(state),
        last_sign_in_at: null,
      };
      state.members.push(member);
      logActivity(state, actor, "INVITE", "school_memberships", member.id);
      return ok({ member }, 201);
    }
    if (method === "PATCH" && rest[1]) {
      const member = state.members.find((item) => item.user_id === rest[1]);
      if (!member) return fail("membre_introuvable", 404);
      Object.assign(member, body);
      logActivity(state, actor, "ROLE_CHANGE", "school_memberships", member.id);
      return ok({ member });
    }
  }

  if (head === "accounting") {
    const sub = rest[1] ?? "";
    if (sub === "overdue") {
      // Échéances (#316), parité app : obligations hors échéancier
      // dérivées des frais de classe, couverture = paiements validés.
      // Relance simulée vers comptabilité et étudiant, aucune sanction.
      if (actor !== "accountant") return fail("permission_finance_requise", 403);
      const coverage = new Map<string, number>();
      for (const payment of state.payments) {
        if (!["validated", "legacy"].includes(String(payment.validation_status))) continue;
        const key = `${payment.student_id}:${payment.fee_id}`;
        coverage.set(key, (coverage.get(key) ?? 0) + Number(payment.montant_gnf ?? 0));
      }
      const obligations = buildObligations({
        installments: state.installments.map((row) => ({
          student_id: String(row.student_id),
          fee_id: String(row.fee_id),
          amount_gnf: Number(row.amount_gnf ?? 0),
          due_date: String(row.due_date),
          status: String(row.status ?? "pending"),
        })),
        fees: state.fees.map((fee) => ({
          id: fee.id,
          classe_id: (fee.classe_id as string | null) ?? null,
          montant_gnf: Number(fee.montant_gnf ?? 0),
          echeance: (fee.echeance as string | null) ?? null,
        })),
        students: state.students
          .filter((student) => !student.archived_at)
          .map((student) => ({
            id: student.id,
            classe_id: (student.classe_id as string | null) ?? null,
          })),
        coverageByStudentFee: coverage,
        todayIso: state.today,
      }).map((obligation) => ({
        ...obligation,
        student_name: studentName(state, obligation.student_id),
        class_name: className(
          state,
          state.students.find((student) => student.id === obligation.student_id)?.classe_id
        ),
      }));
      const overdue = obligations.filter((obligation) => obligation.days_overdue > 0);
      if (method === "GET") return ok({ today: state.today, obligations, overdue });
      if (method === "POST") {
        const keys = Array.isArray(body.obligation_keys)
          ? new Set(body.obligation_keys.filter((k): k is string => typeof k === "string"))
          : null;
        const selected = overdue.filter((o) => !keys || keys.has(o.key));
        logActivity(state, actor, "INSERT", "overdue_alerts", `demo-overdue-${selected.length}`);
        if (selected.length > 0) {
          notifyRole(
            state,
            "accountant",
            "Échéances dépassées",
            `${selected.length} échéance(s) en retard à suivre (démo).`,
            `/${DEMO_SLUG}/accounting`
          );
        }
        const studentSelected = selected.filter((o) => o.student_id === DEMO_STUDENT_ID);
        if (studentSelected.length > 0) {
          notifyRole(
            state,
            "student",
            "Échéance dépassée",
            "Une échéance de frais est dépassée. Consultez votre dossier (démo).",
            `/${DEMO_SLUG}/student-portal`
          );
        }
        return ok({
          simulated: true,
          alerted: selected.length,
          results: selected.map((o) => ({ key: o.key, ok: true })),
          alerts_considered: selected.length,
          alerts_created: selected.length * 2,
          outbox_inserted: selected.length > 0 ? 1 : 0,
          outbox_errors: 0,
          student_alerts_considered: selected.length,
          student_outbox_inserted: studentSelected.length > 0 ? 1 : 0,
          student_outbox_errors: 0,
          students_without_link: 0,
          sanctions_applied: 0,
        });
      }
      return fail("methode_non_autorisee", 405);
    }
    if (sub === "report" && method === "GET") {
      // Rapport filtré (#202), parité app : mêmes filtres/totaux
      // écran, CSV et impression.
      if (actor !== "accountant") return fail("permission_finance_requise", 403);
      const parsed = parseAccountingReportFilters(params);
      if (!parsed.ok) return fail(parsed.error, 400);
      const format = params.get("format") ?? "json";
      if (!["json", "csv", "print"].includes(format)) return fail("format_invalide", 400);
      const report = buildAccountingReport(
        {
          payments: state.payments.map((payment) => ({
            id: payment.id,
            montant_gnf: Number(payment.montant_gnf ?? 0),
            recu_le: String(payment.recu_le),
            validation_status: payment.validation_status as never,
            student_name: studentName(state, payment.student_id),
            fee_label:
              (state.fees.find((fee) => fee.id === payment.fee_id)?.libelle as string | undefined) ?? null,
          })),
          expenses: state.expenses.map((expense) => ({
            id: expense.id,
            libelle: String(expense.libelle),
            categorie: (expense.categorie ?? "autre") as CategorieDepense,
            montant_gnf: Number(expense.montant_gnf ?? 0),
            date_depense: String(expense.date_depense),
            cancelled_at: (expense.cancelled_at as string | null) ?? null,
          })),
        },
        parsed.filters
      );
      if (format === "csv") {
        return { status: 200, text: buildAccountingReportCsv(report), contentType: "text/csv" };
      }
      if (format === "print") {
        return {
          status: 200,
          text: accountingReportPrintLines({
            schoolName: DEMO_SCHOOL_NAME,
            filters: parsed.filters,
            report,
            generatedAt: nowIso(state),
          }).join("\n"),
          contentType: "text/plain",
        };
      }
      return ok({ filters: parsed.filters, rows: report.rows, totaux: report.totaux });
    }
    if (sub === "lookup" && method === "GET") {
      const q = (params.get("q") ?? "").toLocaleLowerCase("fr");
      const results = state.students
        .filter((student) =>
          [student.prenom, student.nom, student.matricule].join(" ").toLocaleLowerCase("fr").includes(q)
        )
        .slice(0, 10)
        .map((student) => ({
          id: student.id,
          name: [student.prenom, student.nom].filter(Boolean).join(" "),
          code_qr: student.code_qr,
          classe: className(state, student.classe_id),
          fees: state.fees.filter((fee) => fee.classe_id === student.classe_id),
        }));
      return ok({ results });
    }
    if (sub === "payments" && rest.length === 2 && method === "POST") {
      const payment: Row = {
        id: nextDemoId(state, "demo1-payment"),
        student_id: String(body.student_id ?? ""),
        fee_id: String(body.fee_id ?? ""),
        montant_gnf: Number(body.montant_gnf ?? 0),
        recu_le: String(body.recu_le ?? state.today),
        validation_status: "validated",
        rejection_reason: null,
        note: (body.note as string) ?? null,
        method: typeof body.method === "string" ? body.method : "especes",
      };
      state.payments.unshift(payment);
      logActivity(state, actor, "INSERT", "payments", payment.id);
      if (payment.student_id === DEMO_STUDENT_ID) {
        const label = `Votre paiement de ${Number(payment.montant_gnf).toLocaleString("fr-FR")} GNF est encaissé (démo).`;
        notifyRole(state, "student", "Paiement encaissé", label, `/${DEMO_SLUG}/student-portal`);
        notifyRole(state, "guardian", "Paiement encaissé", label, `/${DEMO_SLUG}/guardian/monthly-reports`);
      }
      return ok({ payment }, 201);
    }
    if (sub === "payments" && rest[3] === "validation" && method === "PATCH") {
      const payment = state.payments.find((item) => item.id === rest[2]);
      if (!payment) return fail("paiement_introuvable", 404);
      if (payment.validation_status === "validated" || payment.validation_status === "rejected") {
        return fail("paiement_deja_decide", 409);
      }
      if (body.action === "reject") {
        const reason = String(body.reason ?? "").trim();
        if (reason.length < 3) return fail("motif_rejet_requis");
        payment.validation_status = "rejected";
        payment.rejection_reason = reason;
      } else if (body.action === "validate") {
        payment.validation_status = "validated";
        payment.rejection_reason = null;
        if (payment.student_id === DEMO_STUDENT_ID) {
          notifyRole(state, "student", "Paiement validé", `Votre paiement de ${Number(payment.montant_gnf).toLocaleString("fr-FR")} GNF est validé (démo).`, `/${DEMO_SLUG}/student-portal`);
        }
      } else {
        return fail("action_invalide");
      }
      logActivity(state, actor, "UPDATE", "payments", payment.id);
      return ok({ payment });
    }
    if (sub === "payments" && rest[3] === "receipt") {
      return ok({ receipt: { reference: `REC-DEMO-${rest[2]}`, issued_at: nowIso(state) } });
    }
    if (sub === "expenses" && method === "POST") {
      if (actor !== "accountant") return fail("permission_finance_requise", 403);
      const valid = validateDepense(body);
      if (!valid.ok) return fail(valid.error, 400);
      const amount = Number(body.montant_gnf);
      const expense: Row = {
        id: nextDemoId(state, "demo1-expense"),
        libelle: String(body.libelle),
        categorie: typeof body.categorie === "string" ? body.categorie : "autre",
        montant_gnf: amount,
        date_depense: body.date_depense,
        note: typeof body.note === "string" ? body.note.trim() || null : null,
        corrected_at: null,
        correction_reason: null,
        cancelled_at: null,
        cancellation_reason: null,
      };
      state.expenses.unshift(expense);
      logActivity(state, actor, "INSERT", "expenses", expense.id);
      return ok({ expense }, 201);
    }
    if (sub === "expenses" && method === "PATCH" && rest[2]) {
      if (actor !== "accountant") return fail("permission_finance_requise", 403);
      const expense = state.expenses.find((item) => item.id === rest[2]);
      if (!expense) return fail("depense_introuvable", 404);
      if (expense.cancelled_at) return fail("depense_annulee", 409);
      const reason = typeof body.reason === "string" ? body.reason.trim() : "";
      if (reason.length < 3 || reason.length > 500) return fail("motif_requis", 400);

      if (body.cancel === true) {
        expense.cancelled_at = nowIso(state);
        expense.cancelled_by = DEMO_ACTORS[actor].userId;
        expense.cancellation_reason = reason;
        logActivity(state, actor, "UPDATE", "expenses", expense.id);
        return ok({ expense });
      }

      const changes: Record<string, unknown> = {};
      if (body.libelle !== undefined) {
        if (typeof body.libelle !== "string" || body.libelle.trim().length < 2 || body.libelle.trim().length > 120) {
          return fail("libelle_invalide", 400);
        }
        changes.libelle = body.libelle.trim();
      }
      if (body.categorie !== undefined) {
        if (typeof body.categorie !== "string" || !CATEGORIES_DEPENSE.includes(body.categorie as (typeof CATEGORIES_DEPENSE)[number])) {
          return fail("categorie_invalide", 400);
        }
        changes.categorie = body.categorie;
      }
      if (body.montant_gnf !== undefined) {
        const amount = Number(body.montant_gnf);
        if (!Number.isSafeInteger(amount) || amount <= 0) return fail("montant_invalide", 400);
        changes.montant_gnf = amount;
      }
      if (body.date_depense !== undefined) {
        if (typeof body.date_depense !== "string" || !body.date_depense) return fail("date_invalide", 400);
        changes.date_depense = body.date_depense;
      }
      if (body.note !== undefined) {
        if (body.note !== null && (typeof body.note !== "string" || body.note.length > 500)) return fail("note_invalide", 400);
        changes.note = typeof body.note === "string" ? body.note.trim() || null : null;
      }
      if (Object.keys(changes).length === 0) return fail("aucune_modification", 400);
      if (["libelle", "categorie", "montant_gnf", "date_depense"].every((key) => body[key] !== undefined)) {
        const valid = validateDepense(body);
        if (!valid.ok) return fail(valid.error, 400);
      }

      Object.assign(expense, changes, {
        corrected_by: DEMO_ACTORS[actor].userId,
        corrected_at: nowIso(state),
        correction_reason: reason,
      });
      logActivity(state, actor, "UPDATE", "expenses", expense.id);
      return ok({ expense });
    }
    if (sub === "payment-methods") {
      if (method === "GET") return ok({ payment_methods: state.paymentMethods });
      if (method === "PATCH" && rest[2]) {
        const methodRow = state.paymentMethods.find((item) => item.id === rest[2]);
        if (!methodRow) return fail("moyen_introuvable", 404);
        const unchanged = methodRow.is_active === body.is_active;
        methodRow.is_active = Boolean(body.is_active);
        methodRow.updated_at = nowIso(state);
        return ok({ payment_method: methodRow, unchanged });
      }
    }
    if (sub === "fee-schedules") {
      if (method === "GET") return ok({ fee_schedules: state.feeSchedules });
      if (method === "POST" && rest[3] === "generate-obligations") {
        const schedule = state.feeSchedules.find((item) => item.id === rest[2]);
        return ok({
          generation: {
            fee_schedule_id: String(rest[2]),
            version: Number(schedule?.version ?? 1),
            academic_year: "2026-2027",
            item_count: Array.isArray(schedule?.fee_schedule_items)
              ? schedule.fee_schedule_items.length
              : 0,
            class_count: state.classes.length,
            student_count: state.students.length,
            expected_count: state.students.length,
            created_count: state.students.length,
            existing_count: 0,
            skipped_enrollment_count: 0,
            generated_at: nowIso(state),
          },
        });
      }
      if (method === "POST") {
        const schedule: Row = { id: nextDemoId(state, "demo1-schedule"), version: state.feeSchedules.length + 1, status: "draft", published_at: null, fee_schedule_items: [], ...body };
        state.feeSchedules.push(schedule);
        return ok({ fee_schedule: schedule }, 201);
      }
    }
    if (sub === "installment-plans") {
      // Échéanciers (#313), parité app : comptabilité seule, révision /
      // annulation motivées, historique conservé, reste dû exact.
      if (actor !== "accountant") return fail("permission_finance_requise", 403);
      const enrich = (row: Row): Row => ({
        ...row,
        student_name: studentName(state, String(row.student_id)),
        fee_label:
          state.fees.find((fee) => fee.id === row.fee_id)?.libelle ?? null,
        fee_amount_gnf:
          state.fees.find((fee) => fee.id === row.fee_id)?.montant_gnf ?? null,
      });
      if (method === "GET") {
        const studentId = typeof body.student_id === "string" ? body.student_id : null;
        return ok({
          installments: state.installments
            .filter((row) => !studentId || row.student_id === studentId)
            .map(enrich),
        });
      }
      if (method === "POST") {
        const student = state.students.find((item) => item.id === body.student_id);
        const fee = state.fees.find((item) => item.id === body.fee_id);
        if (!student || !fee || student.classe_id !== fee.classe_id) {
          return fail("eleve_ou_frais_invalide");
        }
        if (
          state.installments.some(
            (row) =>
              row.student_id === body.student_id &&
              row.fee_id === body.fee_id &&
              row.status === "pending"
          )
        ) {
          return fail("creation_echeancier_impossible", 409);
        }
        const plan = buildInstallmentPlan({
          totalGnf: Number(fee.montant_gnf),
          count: Number(body.count),
          firstDueDate: String(body.first_due_date ?? ""),
          intervalDays: Number(body.interval_days),
        });
        if (!plan.ok) return fail(plan.error);
        const revision =
          Math.max(
            0,
            ...state.installments
              .filter((row) => row.student_id === body.student_id && row.fee_id === body.fee_id)
              .map((row) => Number(row.plan_revision ?? 1))
          ) + 1;
        const entries = plan.entries.map((entry) => ({
          id: nextDemoId(state, "demo1-installment"),
          student_id: String(body.student_id),
          fee_id: String(body.fee_id),
          ...entry,
          status: "pending",
          plan_revision: revision,
          change_reason: null,
          changed_by: null,
          changed_at: null,
        }));
        state.installments.push(...entries);
        return ok({ installments: entries.map(enrich) }, 201);
      }
      if (method === "PATCH") {
        const change = parseInstallmentPlanChange(body);
        if (!change.ok) return fail(change.error);
        const pending = state.installments.filter(
          (row) =>
            row.student_id === body.student_id &&
            row.fee_id === body.fee_id &&
            row.status === "pending"
        );
        if (!pending.length) return fail("echeancier_introuvable", 404);
        const previousRevision = Math.max(
          ...pending.map((row) => Number(row.plan_revision ?? 1))
        );
        const previousEntries = pending.map((row) => ({ ...row }));
        if (change.action === "cancel") {
          for (const row of pending) {
            row.status = "cancelled";
            row.change_reason = change.reason;
            row.changed_by = userId;
            row.changed_at = nowIso(state);
          }
          state.installmentPlanChanges.push({
            id: nextDemoId(state, "demo1-plan-change"),
            student_id: String(body.student_id),
            fee_id: String(body.fee_id),
            action: "cancel",
            reason: change.reason,
            actor_id: userId,
            previous_revision: previousRevision,
            new_revision: null,
            previous_entries: previousEntries,
            new_entries: null,
            created_at: nowIso(state),
          });
          return ok({
            cancelled: {
              cancelled_count: pending.length,
              previous_revision: previousRevision,
            },
          });
        }
        const fee = state.fees.find((item) => item.id === body.fee_id);
        if (!fee) return fail("echeancier_introuvable", 404);
        const coverage = state.payments
          .filter(
            (payment) =>
              payment.student_id === body.student_id &&
              payment.fee_id === body.fee_id &&
              ["validated", "legacy"].includes(String(payment.validation_status))
          )
          .reduce((sum, payment) => sum + Number(payment.montant_gnf ?? 0), 0);
        const remaining = installmentRemainingGnf({
          feeAmountGnf: Number(fee.montant_gnf),
          coverageGnf: coverage,
        });
        if (remaining <= 0) return fail("echeancier_solde", 409);
        const plan = buildInstallmentPlan({
          totalGnf: remaining,
          count: change.count,
          firstDueDate: change.firstDueDate,
          intervalDays: change.intervalDays,
        });
        if (!plan.ok) return fail(plan.error, 422);
        const newRevision =
          Math.max(
            0,
            ...state.installments
              .filter((row) => row.student_id === body.student_id && row.fee_id === body.fee_id)
              .map((row) => Number(row.plan_revision ?? 1))
          ) + 1;
        for (const row of pending) {
          row.status = "superseded";
          row.change_reason = change.reason;
          row.changed_by = userId;
          row.changed_at = nowIso(state);
        }
        const entries = plan.entries.map((entry) => ({
          id: nextDemoId(state, "demo1-installment"),
          student_id: String(body.student_id),
          fee_id: String(body.fee_id),
          ...entry,
          status: "pending",
          plan_revision: newRevision,
          change_reason: null,
          changed_by: null,
          changed_at: null,
        }));
        state.installments.push(...entries);
        state.installmentPlanChanges.push({
          id: nextDemoId(state, "demo1-plan-change"),
          student_id: String(body.student_id),
          fee_id: String(body.fee_id),
          action: "modify",
          reason: change.reason,
          actor_id: userId,
          previous_revision: previousRevision,
          new_revision: newRevision,
          previous_entries: previousEntries,
          new_entries: entries,
          created_at: nowIso(state),
        });
        return ok({
          plan: {
            installments: entries.map(enrich),
            plan_revision: newRevision,
            previous_revision: previousRevision,
            remaining_gnf: remaining,
            coverage_gnf: coverage,
          },
          installments: entries.map(enrich),
        });
      }
    }
    if (sub === "scholarships") {
      if (rest.length === 2 && method === "GET") {
        if (actor !== "director" && actor !== "accountant") {
          return fail("permission_direction_requise", 403);
        }
        return ok({ scholarships: state.scholarships });
      }
      const scholarshipId = rest[2];
      if (rest[3] === "documents" && !rest[4]) {
        if (method === "GET") {
          return ok({ documents: state.scholarshipDocuments.filter((doc) => doc.scholarship_id === scholarshipId) });
        }
        if (method === "POST") {
          if (actor !== "director") return fail("permission_direction_requise", 403);
          const doc: Row = {
            id: nextDemoId(state, "demo1-schdoc"),
            scholarship_id: scholarshipId,
            file_name: String(body.file_name ?? "justificatif-demo.pdf"),
            mime_type: String(body.mime_type ?? "application/pdf"),
            size_bytes: Number(body.file_size ?? 100000),
            created_at: nowIso(state),
          };
          state.scholarshipDocuments.push(doc);
          return ok({ document: doc }, 201);
        }
      }
      if (rest[3] === "documents" && rest[5] === "download") {
        return ok({ url: "data:text/plain,Justificatif%20de%20d%C3%A9monstration" });
      }
      if (method === "POST" && rest.length === 2) {
        if (actor !== "director") return fail("permission_direction_requise", 403);
        const parsed = parseScholarshipDecision(body);
        if (!parsed.ok) return fail(parsed.error);
        const scholarship: Row = {
          id: nextDemoId(state, "demo1-scholarship"),
          student_id: body.student_id ?? null,
          kind: parsed.decision.kind,
          percentage: parsed.decision.percentage,
          amount_gnf: parsed.decision.amountGnf,
          valid_from: parsed.decision.validFrom,
          valid_to: parsed.decision.validTo,
          funder: parsed.decision.funder,
          status: "active",
          reason: parsed.decision.reason,
          revision: 1,
          supersedes_id: null,
          superseded_by_id: null,
          modification_reason: null,
          created_at: nowIso(state),
        };
        state.scholarships.unshift(scholarship);
        return ok({ scholarship }, 201);
      }
      if (method === "PATCH" && rest.length === 3) {
        // Modification traçable (#314), parité app : Direction seule,
        // nouvelle révision, ancienne conservée `superseded`.
        const current = state.scholarships.find((item) => item.id === scholarshipId);
        if (!current) return fail("avantage_introuvable", 404);
        const gate = checkScholarshipModification({
          role: actor,
          status: String(current.status),
          alreadyApplied: Boolean(current.applied_at),
        });
        if (!gate.allowed) {
          return fail(gate.error, gate.error === "permission_direction_requise" ? 403 : 409);
        }
        const parsed = parseScholarshipModification(body);
        if (!parsed.ok) return fail(parsed.error);
        const scholarship: Row = {
          ...current,
          id: nextDemoId(state, "demo1-scholarship"),
          kind: parsed.decision.kind,
          percentage: parsed.decision.percentage,
          amount_gnf: parsed.decision.amountGnf,
          valid_from: parsed.decision.validFrom,
          valid_to: parsed.decision.validTo,
          funder: parsed.decision.funder,
          status: "active",
          reason: parsed.decision.reason,
          revision: Number(current.revision ?? 1) + 1,
          supersedes_id: current.id,
          superseded_by_id: null,
          modification_reason: parsed.modificationReason,
          created_at: nowIso(state),
        };
        current.status = "superseded";
        current.superseded_by_id = scholarship.id;
        state.scholarships.unshift(scholarship);
        return ok({ scholarship });
      }
      if (method === "POST" && rest[3] === "revoke") {
        if (actor !== "director") return fail("permission_direction_requise", 403);
        const current = state.scholarships.find((item) => item.id === scholarshipId);
        if (!current || current.status !== "active") {
          return fail("avantage_introuvable_ou_deja_revoque", 409);
        }
        current.status = "revoked";
        current.revoked_by = userId;
        current.revoked_at = nowIso(state);
        return ok({ scholarship: current });
      }
    }
    if (method === "GET" && rest.length === 1) {
      return ok({ payments: state.payments, expenses: state.expenses, fees: state.fees });
    }
  }

  if (head === "cash-closure") {
    // Parité app (#536) : clôture recalculée depuis les paiements
    // validés du jour, écart explicite, une clôture par jour.
    if (!["accountant", "director", "admin"].includes(actor)) {
      return fail("permission_finance_requise", 403);
    }
    const closureDate = typeof body.closure_date === "string" ? body.closure_date : state.today;
    const dayPayments = state.payments
      .filter((payment) => String(payment.recu_le).startsWith(closureDate))
      .map((payment) => ({
        montant_gnf: Number(payment.montant_gnf ?? 0),
        validation_status: payment.validation_status as "validated" | "pending" | "rejected" | "legacy",
        method: (payment.method as string) ?? null,
        recu_le: String(payment.recu_le),
      }));
    const summary = summarizeCashClosure(dayPayments);
    if (method === "GET") {
      return ok({ closure_date: closureDate, summary, closures: state.cashClosures });
    }
    if (method === "POST") {
      if (state.cashClosures.some((item) => item.closure_date === closureDate)) {
        return fail("cloture_deja_effectuee", 409);
      }
      const checked = checkCashClosureInput(body);
      if (!checked.ok) return fail(checked.error);
      const discrepancy = closureDiscrepancy(summary, checked.countedCashGnf);
      if (discrepancy !== 0 && !checked.note) {
        return { status: 400, json: { error: "note_requise_si_ecart", discrepancy_gnf: discrepancy } };
      }
      const closure: Row = {
        id: nextDemoId(state, "demo1-closure"),
        closure_date: closureDate,
        collected_gnf: summary.collectedGnf,
        cash_expected_gnf: summary.cashExpectedGnf,
        counted_cash_gnf: checked.countedCashGnf,
        discrepancy_gnf: discrepancy,
        payments_count: summary.paymentsCount,
        by_method: summary.byMethod,
        note: checked.note,
        closed_by: userId,
        created_at: nowIso(state),
      };
      state.cashClosures.unshift(closure);
      logActivity(state, actor, "INSERT", "cash_closures", closure.id);
      notifyRole(state, "director", "Clôture de journée", `Encaissé ${summary.collectedGnf.toLocaleString("fr-FR")} GNF, écart ${discrepancy.toLocaleString("fr-FR")} GNF (démo).`, `/${DEMO_SLUG}/accounting`);
      return ok({ closure }, 201);
    }
    return fail("methode_non_autorisee", 405);
  }

  if (head === "announcements") {
    // Parité app (#534) : publication réservée à la Direction,
    // consultation par les familles après coup.
    if (method === "GET") {
      return ok({ announcements: state.announcements.filter((item) => item.status === "published") });
    }
    if (actor !== "director" && actor !== "admin") {
      return fail("publication_reservee_direction", 403);
    }
    if (method === "POST") {
      const title = typeof body.title === "string" ? body.title.trim() : "";
      const text = typeof body.body === "string" ? body.body.trim() : "";
      if (title.length < 3 || text.length < 3) return fail("annonce_invalide");
      const announcement: Row = {
        id: nextDemoId(state, "demo1-announcement"),
        title,
        body: text,
        audience: typeof body.audience === "string" ? body.audience : "guardians",
        status: "published",
        published_by: userId,
        published_at: nowIso(state),
        created_at: nowIso(state),
      };
      state.announcements.unshift(announcement);
      notifyRole(state, "student", title, `${text} (démo)`, `/${DEMO_SLUG}/student-portal`);
      notifyRole(state, "guardian", title, `${text} (démo)`, `/${DEMO_SLUG}/guardian/announcements`);
      logActivity(state, actor, "INSERT", "announcements", announcement.id);
      return ok({ announcement }, 201);
    }
    if (method === "PATCH") {
      const announcement = state.announcements.find((item) => item.id === body.announcement_id);
      if (!announcement || announcement.status !== "published") return fail("annonce_introuvable", 404);
      announcement.status = "archived";
      return ok({ announcement });
    }
    return fail("methode_non_autorisee", 405);
  }

  if (head === "scan" && method === "POST") {
    // Parité app : le scan de la carte crée la présence, un rejeu
    // (resynchronisation) ne crée jamais de doublon le même jour.
    if (!["attendance_agent", "admin"].includes(actor)) {
      return fail("pointage_reserve_agent", 403);
    }
    const code = typeof body.code_qr === "string" ? body.code_qr : "";
    const student = state.students.find(
      (item) => item.code_qr === code || item.id === body.student_id || item.matricule === code
    );
    if (!student) return fail("carte_inconnue", 404);
    const course =
      state.courses.find((item) => item.id === body.course_id) ??
      state.courses.find((item) => item.classe_id === student.classe_id);
    if (!course) return fail("cours_introuvable", 404);
    const existing = state.attendance.find(
      (item) =>
        item.student_id === student.id &&
        item.course_id === course.id &&
        String(item.scanned_at).startsWith(state.today)
    );
    if (existing) return ok({ attendance: existing, deduplicated: true });
    const entry: Row = {
      id: nextDemoId(state, "demo1-attendance"),
      student_id: student.id,
      course_id: course.id,
      scanned_at: `${state.today}T08:05:00.000Z`,
      statut: "present",
      motif: "Scan QR (démo)",
      source: "qr",
    };
    state.attendance.unshift(entry);
    logActivity(state, actor, "INSERT", "attendance", entry.id);
    return ok({ attendance: entry, deduplicated: false }, 201);
  }

  if (head === "school-life" && rest[1] === "fees") {
    if (method === "GET") return ok({ fees: state.fees });
    if (method === "POST") {
      const fee: Row = {
        id: nextDemoId(state, "demo1-fee"),
        classe_id: String(body.classe_id ?? ""),
        libelle: String(body.libelle ?? "Frais"),
        annee_scolaire: String(body.annee_scolaire ?? "2026-2027"),
        montant_gnf: Number(body.montant_gnf ?? 0),
        echeance: (body.echeance as string) ?? null,
        created_at: nowIso(state),
      };
      state.fees.push(fee);
      logActivity(state, actor, "INSERT", "fees", fee.id);
      return ok({ fee }, 201);
    }
  }

  if (head === "admissions") {
    if (rest[1] === "programs") {
      if (method === "GET") {
        return ok({
          catalogue: state.catalogue.map((entry) => {
            const program = state.programs.find((item) => item.id === entry.program_id);
            const year = state.academicYears[0];
            return {
              ...entry,
              program: program ? { id: program.id, name: program.name, code: program.code } : null,
              academic_year: year ? { id: year.id, label: year.label } : null,
            };
          }),
          program_options: state.programs.map((program) => ({ id: program.id, name: program.name, code: program.code })),
          academic_year_options: state.academicYears.map((year) => ({ id: year.id, label: year.label, is_current: year.is_current })),
        });
      }
      if (method === "POST") {
        const entry: Row = {
          id: nextDemoId(state, "demo1-catalogue"),
          etat: "non_publie",
          is_published: false,
          publication_version: 0,
          published_at: null,
          ...body,
        };
        state.catalogue.push(entry);
        return ok({ catalogue_entry: entry }, 201);
      }
      if (method === "PATCH" && rest[2]) {
        const entry = state.catalogue.find((item) => item.id === rest[2]);
        if (!entry) return fail("entree_introuvable", 404);
        const action = String(body.action ?? "");
        const next = action === "publish" ? "ouvert" : action === "unpublish" ? "non_publie" : "archive";
        const unchanged = entry.etat === next;
        entry.etat = next;
        entry.is_published = next === "ouvert";
        if (next === "ouvert" && !unchanged) {
          entry.publication_version = Number(entry.publication_version ?? 0) + 1;
          entry.published_at = nowIso(state);
        }
        return ok({ catalogue_entry: entry, unchanged });
      }
    }
    if (rest[1] === "applications") {
      if (rest.length === 2 && method === "GET") {
        let rows = state.applications.slice();
        const status = params.get("status");
        if (status) rows = rows.filter((app) => app.status === status);
        const { page, total } = paginate(rows, params);
        return ok({ applications: page.map((app) => applicationListItem(state, app)), total });
      }
      const app = state.applications.find((item) => item.id === rest[2]);
      if (!app) return fail("candidature_introuvable", 404);
      if (rest[3] === "convert" && method === "POST") {
        // Parité app : conversion = étudiant créé une seule fois,
        // carte QR générable, échéancier de la classe rattaché.
        if (app.status === "converted" && app.converted_student_id) {
          const existing = state.students.find((item) => item.id === app.converted_student_id);
          return ok({ application: applicationDetail(state, app), student: existing, deduplicated: true });
        }
        if (app.status !== "accepted") return fail("dossier_non_accepte", 409);
        const fullName = String((app.candidate as Row)?.full_name ?? "Nouvel étudiant");
        const [prenom, ...restName] = fullName.split(" ");
        const program = state.programs.find((item) => item.id === app.program_id);
        const classe =
          state.classes.find((item) => String(program?.name ?? "").includes("Droit") && String(item.nom).includes("Droit")) ??
          state.classes[0];
        const matricule = `D1-26-${String(state.students.length + 1).padStart(3, "0")}`;
        const student: Row = {
          id: nextDemoId(state, "demo1-student"),
          nom: restName.join(" ") || prenom,
          prenom: restName.length ? prenom : null,
          code_qr: `DEMO-QR-${matricule}`,
          matricule,
          classe_id: classe.id,
          email: ((app.candidate as Row)?.email as string) ?? null,
          telephone: null,
          archived_at: null,
          created_at: nowIso(state),
          photo_url: null,
        };
        state.students.push(student);
        app.status = "converted";
        app.converted_at = nowIso(state);
        app.converted_student_id = student.id;
        notifyRole(state, "registrar", "Nouvel étudiant inscrit", `${fullName} (${matricule}) — carte QR à générer (démo).`, `/${DEMO_SLUG}/scolarite`);
        notifyRole(state, "accountant", "Nouvel étudiant à facturer", `${fullName} (${matricule}) — échéancier à encaisser (démo).`, `/${DEMO_SLUG}/accounting`);
        logActivity(state, actor, "INSERT", "students", student.id);
        return ok({
          application: applicationDetail(state, app),
          student,
          fee_schedule_id: state.feeSchedules[0]?.id ?? null,
          deduplicated: false,
        }, 201);
      }
      if (rest[3] === "admission-letter") {
        return ok({ letter: { reference: `ADM-${String(app.reference)}`, issued_at: nowIso(state) } });
      }
      if (method === "GET") return ok({ application: applicationDetail(state, app) });
      if (method === "PATCH") {
        if (typeof body.admin_notes === "string") app.admin_notes = body.admin_notes;
        if (typeof body.status === "string") {
          app.status = body.status;
          if (typeof body.decision_reason === "string") app.decision_reason = body.decision_reason;
          if (["accepted", "rejected"].includes(body.status)) app.decided_at = nowIso(state);
          if (body.status === "under_review") app.reviewed_at = nowIso(state);
          (app.application_events as Row[]).unshift({
            id: nextDemoId(state, "demo1-appevent"),
            event_type: body.status,
            actor_id: userId,
            actor_role: actor,
            reason: (body.decision_reason as string) ?? null,
            description: `Statut : ${body.status} (démo)`,
            created_at: nowIso(state),
          });
          if (app.candidate_id === DEMO_ACTORS.candidate.userId) {
            state.candidateNotifications.unshift({
              id: nextDemoId(state, "demo1-candnotif"),
              candidate_id: app.candidate_id,
              title: "Mise à jour de votre candidature",
              message: `${String(app.reference)} : ${body.status} (démo).`,
              is_read: false,
              created_at: nowIso(state),
            });
          }
          logActivity(state, actor, "UPDATE", "applications", app.id);
        }
        return ok({ application: applicationDetail(state, app) });
      }
    }
  }

  if (head === "support") {
    if (rest[1] === "tickets") {
      if (method === "GET") return ok({ tickets: state.tickets });
      if (method === "POST") {
        const ticket: Row = {
          id: nextDemoId(state, "demo1-ticket"),
          reference: `SUP-DEMO-${String(state.seq).slice(-3)}`,
          status: "open",
          created_at: nowIso(state),
          ...body,
        };
        state.tickets.unshift(ticket);
        return ok({ ticket }, 201);
      }
      if (method === "PATCH" && rest[2]) {
        const ticket = state.tickets.find((item) => item.id === rest[2]);
        if (!ticket) return fail("ticket_introuvable", 404);
        ticket.status = String(body.status ?? ticket.status);
        return ok({ ticket });
      }
    }
    if (rest[1] === "incidents") {
      if (method === "GET") return ok({ incidents: state.incidents });
      if (method === "POST") {
        const incident: Row = {
          id: nextDemoId(state, "demo1-incident"),
          reference: `INC-DEMO-${String(state.seq).slice(-3)}`,
          status: "declared",
          detected_at: nowIso(state),
          ...body,
        };
        state.incidents.unshift(incident);
        notifyRole(state, "registrar", "Incident signalé", `${String(incident.title ?? "Incident")} — à réorganiser (démo).`, `/${DEMO_SLUG}/scolarite`);
        notifyRole(state, "director", "Incident signalé", `${String(incident.title ?? "Incident")} (démo).`, `/${DEMO_SLUG}/dashboard`);
        return ok({ incident }, 201);
      }
      if (method === "PATCH" && rest[2]) {
        const incident = state.incidents.find((item) => item.id === rest[2]);
        if (!incident) return fail("incident_introuvable", 404);
        incident.status = String(body.status ?? incident.status);
        return ok({ incident });
      }
    }
  }

  if (head === "guardian" && method === "GET" && ["overview", "attendance", "payments", "announcements"].includes(rest[1] ?? "")) {
    // Parité #583 : espace parents en consultation uniquement.
    if (actor !== "guardian") return fail("acces_refuse", 403);
    const requested = params.get("student_id");
    if (requested !== null && requested !== DEMO_STUDENT_ID) return fail("acces_refuse", 403);
    if (rest[1] === "overview") {
      const student = state.students.find((item) => item.id === DEMO_STUDENT_ID);
      return ok({
        school: { id: "demo1-school", name: DEMO_SCHOOL_NAME, slug: DEMO_SLUG },
        students: student ? [{
          id: student.id, nom: student.nom, prenom: student.prenom, matricule: student.matricule,
          allowed_scopes: ["presence", "results_published", "communications"],
          relationship: "parent",
        }] : [],
      });
    }
    if (rest[1] === "attendance") {
      return ok({ attendance: state.attendance.filter((entry) => entry.student_id === DEMO_STUDENT_ID) });
    }
    if (rest[1] === "payments") {
      const reductions = state.scholarships.filter(
        (item) => item.student_id === DEMO_STUDENT_ID && item.status === "active"
      );
      const payments = state.payments
        .filter((payment) => payment.student_id === DEMO_STUDENT_ID)
        .map((payment) => ({
          ...payment,
          provider_reference: null,
          payment_methods: { name: "Espèces", type: "cash" },
          fees: { label: state.fees.find((fee) => fee.id === payment.fee_id)?.libelle ?? "Frais (démo)" },
        }));
      return ok({
        payments,
        reductions,
        reductions_gnf: reductions.reduce((sum, item) => sum + Number(item.amount_gnf ?? 0), 0),
      });
    }
    return ok({ announcements: state.announcements.filter((item) => item.status === "published") });
  }

  if (head === "guardian" && rest[1] === "results" && method === "GET") {
    // Parité #582 : résultats publiés de l'enfant, lecture seule,
    // nom de l'étudiant (jamais un identifiant technique).
    if (actor !== "guardian") return fail("acces_refuse", 403);
    const requested = params.get("student_id");
    if (requested !== null && requested !== DEMO_STUDENT_ID) return fail("acces_refuse", 403);
    const results = state.results
      .filter((result) => result.student_id === DEMO_STUDENT_ID && result.status === "published")
      .map((result) => ({
        ...result,
        student_name: studentName(state, result.student_id),
        student_matricule: state.students.find((item) => item.id === result.student_id)?.matricule ?? null,
        published_at: result.published_at ?? result.created_at ?? null,
      }));
    return ok({ school: { id: "demo1-school", name: DEMO_SCHOOL_NAME, slug: DEMO_SLUG }, results });
  }

  if (head === "guardian" && rest[1] === "monthly-reports" && method === "GET") {
    // Consultation parent (lecture seule) : rapport mensuel de
    // présence de son enfant, calculé depuis l'état fictif partagé.
    const month = params.get("month") ?? state.today.slice(0, 7);
    const entries = state.attendance.filter(
      (entry) =>
        entry.student_id === DEMO_STUDENT_ID &&
        String(entry.scanned_at ?? "").startsWith(month)
    );
    const count = (status: string) =>
      entries.filter((entry) => entry.statut === status).length;
    return ok({
      school: { id: "demo1-school", name: DEMO_SCHOOL_NAME, slug: DEMO_SLUG },
      month,
      reports: [
        {
          id: "demo1-guardian-report-001",
          student_id: DEMO_STUDENT_ID,
          student_name: studentName(state, DEMO_STUDENT_ID),
          student_matricule:
            state.students.find((item) => item.id === DEMO_STUDENT_ID)?.matricule ?? null,
          month,
          present_count: count("present"),
          absent_count: count("absent"),
          late_count: count("retard"),
          total_count: entries.length,
          generated_at: nowIso(state),
        },
      ],
    });
  }

  if (head === "student-portal" && rest[1] === "documents" && rest[3] === "download" && method === "GET") {
    // Téléchargement personnel (#203), parité app : seul le document
    // de l'étudiant démo, URL signée courte simulée, ID forgé refusé.
    if (params.get("student_id") && params.get("student_id") !== DEMO_STUDENT_ID) {
      return fail("dossier_autre_etudiant_interdit", 403);
    }
    if (rest[2] !== "demo1-doc-001") return fail("document_introuvable", 404);
    return ok({
      url: `/${DEMO_SLUG}/student-portal?document=ATT-DEMO-001`,
      expires_in: 60,
    });
  }

  if (head === "student-portal" && rest[1] === "transcript" && method === "GET") {
    // Relevé versionné (#187), parité app : publiés de l'étudiant démo
    // uniquement, document de consultation non officiel.
    if (params.get("student_id") && params.get("student_id") !== DEMO_STUDENT_ID) {
      return fail("dossier_autre_etudiant_interdit", 403);
    }
    const student = state.students.find((item) => item.id === DEMO_STUDENT_ID);
    const transcript = buildTranscript({
      schoolName: DEMO_SCHOOL_NAME,
      studentName: studentName(state, DEMO_STUDENT_ID),
      matricule: (student?.matricule as string | null) ?? null,
      studentId: DEMO_STUDENT_ID,
      generatedAt: nowIso(state),
      results: state.results.map((result) => ({
        id: result.id,
        student_id: String(result.student_id),
        status: String(result.status),
        average: result.average === null || result.average === undefined ? null : Number(result.average),
        credits_earned: result.credits_earned === null || result.credits_earned === undefined ? null : Number(result.credits_earned),
        decision: (result.decision as string | null) ?? null,
        published_at: (result.published_at as string | null) ?? null,
        period_label: "Semestre (démo)",
        academic_rule_id: (result.academic_rule_id as string | null) ?? null,
        deliberation_reference: null,
        revision: null,
      })),
    });
    if (params.get("format") === "json") {
      return ok({
        version: transcript.version,
        generated_at: transcript.generated_at,
        official: transcript.official,
        total_credits: transcript.total_credits,
        results: transcript.results,
      });
    }
    return { status: 200, text: transcript.lines.join("\n"), contentType: "text/plain" };
  }

  if (head === "student-portal" && method === "GET") {
    const student = state.students.find((item) => item.id === DEMO_STUDENT_ID);
    const payments = state.payments
      .filter(
        (payment) =>
          payment.student_id === DEMO_STUDENT_ID &&
          (payment.validation_status === "validated" || payment.validation_status === "legacy")
      )
      .map((payment) => ({
        id: payment.id,
        montant_gnf: Number(payment.montant_gnf ?? 0),
        recu_le: payment.recu_le,
      }));
    const results = state.results
      .filter((result) => result.student_id === DEMO_STUDENT_ID && result.status === "published")
      .map((result) => ({
        id: result.id,
        average: result.average,
        credits_earned: result.credits_earned,
        decision: result.decision,
        published_at: result.created_at,
      }));
    return ok({
      school: { name: DEMO_SCHOOL_NAME, slug: DEMO_SLUG },
      profile: {
        nom: String(student?.nom ?? "Diallo"),
        prenom: (student?.prenom as string) ?? null,
        matricule: (student?.matricule as string) ?? null,
        email: (student?.email as string) ?? null,
      },
      results,
      documents: [
        { id: "demo1-doc-001", document_type: "attestation_scolarite", reference: "ATT-DEMO-001", issued_at: state.today },
      ],
      finance: {
        reductions_gnf: state.scholarships
          .filter((item) => item.student_id === DEMO_STUDENT_ID && item.status === "active")
          .reduce((sum, item) => sum + Number(item.amount_gnf ?? 0), 0),
        reductions: state.scholarships.filter(
          (item) => item.student_id === DEMO_STUDENT_ID && item.status === "active"
        ),
        collected_gnf: payments.reduce((sum, payment) => sum + payment.montant_gnf, 0),
        payments,
        pending_payments: state.payments
          .filter(
            (payment) =>
              payment.student_id === DEMO_STUDENT_ID &&
              payment.validation_status === "pending"
          )
          .map((payment) => ({
            id: payment.id,
            montant_gnf: Number(payment.montant_gnf ?? 0),
            recu_le: payment.recu_le,
          })),
      },
    });
  }

  if (head === "lesson-logs") {
    if (method === "GET") return ok({ lesson_logs: state.lessonLogs });
    if (method === "POST") {
      const log: Row = { id: nextDemoId(state, "demo1-lesson"), status: "published", created_at: nowIso(state), ...body };
      state.lessonLogs.unshift(log);
      return ok({ lesson_log: log }, 201);
    }
  }

  if (head === "teaching-sessions") {
    if (method === "GET") return ok({ teaching_sessions: state.teachingSessions });
    if (method === "POST") {
      const session: Row = {
        id: nextDemoId(state, "demo1-session"),
        teacher_id: state.courses[0]?.teacher_id ?? null,
        student_group_id: null,
        status: "scheduled",
        cancel_reason: null,
        ...body,
      };
      state.teachingSessions.push(session);
      return ok({ teaching_session: session }, 201);
    }
    if (method === "PATCH") {
      const session = state.teachingSessions.find((item) => item.id === body.id);
      if (!session) return fail("seance_introuvable", 404);
      if (body.action === "cancel") {
        session.status = "cancelled";
        session.cancel_reason = (body.cancel_reason as string) ?? null;
        const label = `Séance annulée : ${String(session.cancel_reason ?? "réorganisation")} (démo).`;
        notifyRole(state, "student", "Séance annulée", label, `/${DEMO_SLUG}/student-portal`);
        notifyRole(state, "guardian", "Séance annulée", label, `/${DEMO_SLUG}/guardian/announcements`);
      }
      return ok({ teaching_session: session });
    }
  }

  if (head === "administrative-enrollments" && method === "PATCH") {
    const enrollment = state.enrollments.find((item) => item.id === body.id);
    if (!enrollment) return fail("inscription_introuvable", 404);
    enrollment.status = String(body.to_status ?? enrollment.status);
    return ok({ enrollment });
  }

  if (head === "student-grades") {
    if (method === "PATCH") {
      const grade = state.gradeTasks.find((item) => item.id === body.id);
      if (!grade) return fail("note_introuvable", 404);
      if (body.action !== "validate") return fail("champs_invalides");
      const previous = grade.supersedes_id
        ? state.gradeTasks.find((item) => item.id === grade.supersedes_id)
        : undefined;
      const decision = checkCorrectionValidation({
        role: actor,
        status: String(grade.status),
        enteredBy: (grade.entered_by as string | null) ?? null,
        validatorId: userId,
        previousStatus: previous ? String(previous.status) : null,
      });
      if (!decision.allowed) return fail(decision.error, 422);
      const recalculation = previous?.status === "published";
      if (previous && ["validated", "published"].includes(String(previous.status))) {
        previous.status = "superseded";
      }
      grade.status = "validated";
      grade.validated_by = userId;
      grade.validated_at = nowIso(state);
      return ok({
        student_assessment_grade: grade,
        grade,
        result_recalculation_required: recalculation,
      });
    }
    if (method === "POST") {
      const studentId = String(body.student_id ?? DEMO_STUDENT_ID);
      // Parité app : la route réelle verrouille par inscription/période
      // publiée ; la démo, sans ce lien, verrouille la correction qui
      // vise une note publiée (supersedes_id ou motif de correction).
      // Une saisie nouvelle sur une autre évaluation reste possible.
      const targetGrade = body.supersedes_id
        ? state.gradeTasks.find((item) => item.id === body.supersedes_id)
        : body.correction_reason
          ? state.gradeTasks.find(
              (item) => item.student_id === studentId && item.status === "published"
            )
          : undefined;
      const publishedResult = targetGrade?.status === "published";
      if (publishedResult && body.post_publication_correction !== true) {
        return fail("resultat_publie_verrouille", 409);
      }
      if (publishedResult && body.post_publication_correction === true) {
        const gate = checkPostPublicationCorrection({
          role: actor,
          reason: typeof body.correction_reason === "string" ? body.correction_reason : null,
          status: String(body.status ?? "submitted"),
        });
        if (!gate.allowed) {
          return fail(
            gate.error,
            gate.error === "correction_post_publication_reservee" ? 403 : 422
          );
        }
        const latest = state.gradeTasks
          .filter((item) => item.student_id === studentId)
          .sort((a, b) => Number(b.revision ?? 1) - Number(a.revision ?? 1))[0];
        if (!latest) return fail("note_publiee_introuvable", 422);
        if (latest.status === "submitted" && latest.correction_reason) {
          return fail("correction_deja_en_attente_validation", 409);
        }
        const grade: Row = {
          id: nextDemoId(state, "demo1-grade"),
          student_id: studentId,
          score: body.score ?? null,
          grade_state: body.grade_state ?? "present",
          status: "submitted",
          revision: Number(latest.revision ?? 1) + 1,
          supersedes_id: latest.id,
          correction_reason: String(body.correction_reason).trim(),
          entered_by: userId,
          created_at: nowIso(state),
        };
        state.gradeTasks.unshift(grade);
        return ok(
          {
            student_assessment_grade: grade,
            grade,
            post_publication_correction: true,
            validation_required: true,
          },
          201
        );
      }
      const grade: Row = { id: nextDemoId(state, "demo1-grade"), student_id: studentId, score: body.score ?? null, status: String(body.status ?? "draft"), revision: 1, supersedes_id: null, correction_reason: body.correction_reason ?? null, entered_by: userId, created_at: nowIso(state) };
      state.gradeTasks.unshift(grade);
      return ok({ student_assessment_grade: grade, grade }, 201);
    }
  }

  if (head === "student-results" && rest[1] === "ranking" && method === "GET") {
    // Parité #582 : classement école (personnel académique).
    if (actor === "student" || actor === "guardian" || actor === "candidate" || !roleCanAccess(actor as SchoolRole, "academic_read")) {
      return fail("permission_requise", 403);
    }
    const rows = state.results.filter((result) =>
      ["calculated", "validated", "published"].includes(String(result.status))
    );
    const ranked = rankResults(rows.map((row) => ({
      student_id: String(row.student_id),
      average: row.average === null || row.average === undefined ? null : Number(row.average),
      status: String(row.status),
    })));
    const byStudent = new Map(ranked.map((row) => [row.student_id, row]));
    const ranking = rows.map((row) => ({
      ...row,
      student_name: studentName(state, row.student_id),
      student_matricule: state.students.find((item) => item.id === row.student_id)?.matricule ?? null,
      rank: byStudent.get(String(row.student_id))?.rank ?? null,
      tie: byStudent.get(String(row.student_id))?.tie ?? false,
    })).sort((a, b) => (a.rank ?? 999999) - (b.rank ?? 999999));
    return ok({ ranking, total_ranked: ranked.filter((row) => row.rank !== null).length });
  }

  if (head === "student-results" && rest[2] === "bulletin" && method === "GET") {
    if (actor === "student" || actor === "guardian" || actor === "candidate" || !roleCanAccess(actor as SchoolRole, "academic_read")) {
      return fail("permission_requise", 403);
    }
    const result = state.results.find((item) => item.id === rest[1]);
    if (!result) return fail("resultat_introuvable", 404);
    const ranked = rankResults(state.results
      .filter((row) => ["calculated", "validated", "published"].includes(String(row.status)))
      .map((row) => ({ student_id: String(row.student_id), average: row.average === null || row.average === undefined ? null : Number(row.average), status: String(row.status) })));
    const mine = ranked.find((row) => row.student_id === result.student_id);
    const lines = formatBulletinLines({
      schoolName: DEMO_SCHOOL_NAME,
      studentName: studentName(state, result.student_id),
      periodLabel: "Semestre (démo)",
      average: result.average === null || result.average === undefined ? null : Number(result.average),
      creditsEarned: result.credits_earned === null || result.credits_earned === undefined ? null : Number(result.credits_earned),
      decision: (result.decision as string) ?? null,
      rank: mine?.rank ?? null,
      totalRanked: ranked.filter((row) => row.rank !== null).length,
      status: String(result.status),
    });
    return { status: 200, text: lines.join("\n"), contentType: "text/plain" };
  }

  if (head === "student-results" && method === "POST") {
    const result = state.results.find((item) => item.id === body.result_id);
    if (!result) return fail("resultat_introuvable", 404);
    if (body.action === "validate") {
      if (result.status !== "calculated") return fail("transition_interdite", 409);
      result.status = "validated";
    } else if (body.action === "publish") {
      // Invisible avant publication : seul un résultat validé
      // (délibérations) peut être publié.
      if (result.status !== "validated") return fail("transition_interdite", 409);
      result.status = "published";
      result.published_at = nowIso(state);
      if (result.student_id === DEMO_STUDENT_ID) {
        notifyRole(state, "student", "Résultat publié", "Votre résultat est disponible dans votre portail (démo).", `/${DEMO_SLUG}/student-portal`);
        notifyRole(state, "guardian", "Résultat publié", "Le résultat de votre enfant est consultable (démo).", `/${DEMO_SLUG}/guardian/results`);
      }
    } else {
      return fail("action_invalide");
    }
    return ok({ result });
  }

  if (head === "student-progressions" && method === "POST") {
    const progression: Row = { id: nextDemoId(state, "demo1-progression"), ...body };
    state.progressions.push(progression);
    return ok({ progression }, 201);
  }

  if (head === "subscription") {
    if (actor !== "director" && actor !== "admin" && actor !== "accountant") {
      return fail("permission_facturation_requise", 403);
    }
    if (rest[1] === "usage") {
      // Quotas (#211), parité app : mesures serveur fictives sur
      // sources définies, alertes sans blocage inventé.
      const period = state.today.slice(0, 7);
      const storageBytes = state.scholarshipDocuments.reduce(
        (sum, doc) => sum + Number(doc.size_bytes ?? 0),
        0
      );
      const scans = state.attendance.filter(
        (entry) => entry.source === "scan" || entry.source === "qr"
      ).length;
      const quotas = { max_users: 50, max_students: 2000, max_storage_gb: 20, max_scans: null };
      const evaluations = [
        evaluateQuota("users", state.members.length, quotas.max_users),
        evaluateQuota("students", state.students.length, quotas.max_students),
        evaluateQuota("storage_gb", storageGbFromBytes(storageBytes), quotas.max_storage_gb),
        evaluateQuota("scans", scans, null),
      ];
      const alerts = quotaAlerts(evaluations, period);
      if (method === "POST") {
        if (body.action !== "evaluate_alerts") {
          return fail("mesure_usage_plateforme_requise", 403);
        }
        return ok({
          period,
          evaluations,
          alerts,
          outbox_inserted: 0,
          outbox_errors: 0,
          blocking_applied: false,
          blocking_policy: "a_decider",
        });
      }
      return ok({
        period,
        usage: [
          { metric_name: "users", value: state.members.length, source: "school_memberships actives du tenant", period_start: state.today, period_end: state.today },
          { metric_name: "students", value: state.students.length, source: "students non archivés du tenant", period_start: state.today, period_end: state.today },
          { metric_name: "storage_gb", value: storageGbFromBytes(storageBytes), source: "tailles enregistrées des pièces du tenant (bourses + candidatures)", period_start: state.today, period_end: state.today },
          { metric_name: "scans", value: scans, source: "présences source=scan du tenant sur la période", period_start: state.today, period_end: state.today },
        ],
        evaluations,
        alerts,
        blocking_policy: "a_decider",
        quotas,
      });
    }
    if (rest[1] === "invoices") return ok({ invoices: [] });
    return ok({
      subscription: {
        id: "demo1-subscription",
        billing_cycle: "monthly",
        status: "active",
        current_period_start: state.today,
        current_period_end: state.today,
        cancelled_at: null,
        trial_end: null,
        billing_email: DEMO_ACTORS.director.email,
        billing_name: DEMO_SCHOOL_NAME,
        billing_address: null,
        last_payment_at: null,
        last_payment_amount_gnf: null,
        plans: {
          code: "demo",
          name: "Forfait démonstration",
          description: "Données fictives, aucun paiement réel.",
          price_monthly_gnf: null,
          price_yearly_gnf: null,
          max_users_per_school: 50,
          max_students_per_school: 2000,
          max_storage_gb: 20,
        },
      },
      entitlements: {
        subscription_status: "active",
        active_modules: ["academic", "finance", "admin", "communication"],
        max_users: 50,
        max_students: 2000,
        max_storage_gb: 20,
        can_use_module_academic: true,
        can_use_module_finance: true,
        can_use_module_admin: true,
        can_use_module_communication: true,
      },
      invoices: [],
    });
  }

  if (head === "settings") {
    const canManage = actor === "director" || actor === "admin";
    // Hub Paramètres : director/admin tout, accountant/registrar lecture
    // de leurs sections ; audit réservé director/admin (parité app).
    if (rest[1] === "hub" && method === "GET") {
      if (!canManage && actor !== "accountant" && actor !== "registrar") {
        return fail("permission_refusee", 403);
      }
      const hub = buildDemoSettingsHubData(state);
      if (!canManage) hub.audit = [];
      return ok(hub);
    }
    if (rest[1] === "audit" && method === "GET") {
      if (!canManage) return fail("permission_refusee", 403);
      return ok({ audit: buildDemoSettingsHubData(state).audit });
    }
    if (rest[1] === "profile" && method === "PATCH") {
      if (!canManage) return fail("permission_refusee", 403);
      const name = typeof body.name === "string" ? body.name.trim() : state.schoolProfile.name;
      if (name.length < 2 || name.length > 160) return fail("champs_invalides");
      for (const key of ["contact_email", "phone", "address", "website", "logo_url"] as const) {
        if (key in body) {
          const value = body[key];
          state.schoolProfile[key] =
            typeof value === "string" && value.trim() ? value.trim() : null;
        }
      }
      state.schoolProfile.name = name;
      logActivity(state, actor, "PROFILE_UPDATE", "schools", "demo1-school");
      return ok({ school: { id: "demo1-school", slug: DEMO_SLUG, ...state.schoolProfile } });
    }
    if (rest.length === 1 && method === "GET") {
      if (!canManage) return fail("permission_refusee", 403);
      return ok({ settings: buildDemoSettingsHubData(state).localization });
    }
    if (rest.length === 1 && method === "PUT") {
      if (!canManage) return fail("permission_refusee", 403);
      const next = { ...state.localization };
      if (typeof body.timezone === "string") {
        if (!(SUPPORTED_TIMEZONES as readonly string[]).includes(body.timezone)) {
          return fail("parametres_non_enregistres");
        }
        next.timezone = body.timezone;
      }
      if (typeof body.locale === "string") {
        if (!(SUPPORTED_LOCALES as readonly string[]).includes(body.locale)) {
          return fail("parametres_non_enregistres");
        }
        next.locale = body.locale;
      }
      if (typeof body.currency_code === "string") {
        const currency = SUPPORTED_CURRENCIES.find((item) => item.code === body.currency_code);
        if (!currency) return fail("parametres_non_enregistres");
        next.currency_code = currency.code;
        next.currency_symbol = currency.symbol;
        next.currency_decimals = currency.decimals;
      }
      if (typeof body.date_format === "string") next.date_format = body.date_format;
      if (typeof body.time_format === "string") next.time_format = body.time_format;
      if (typeof body.datetime_format === "string") next.datetime_format = body.datetime_format;
      if (typeof body.number_format === "string") next.number_format = body.number_format;
      if (body.week_start === 0 || body.week_start === 1) next.week_start = body.week_start;
      state.localization = next;
      logActivity(state, actor, "SETTINGS_UPDATE", "school_settings", "demo1-school");
      return ok({ ok: true, settings: buildDemoSettingsHubData(state).localization });
    }
    return fail("route_demo_introuvable", 404);
  }

  // Années scolaires du hub : création / année en cours persistées,
  // academic_write uniquement (director/admin/registrar).
  if (head === "academic-years") {
    if (!roleCanAccess(actor as SchoolRole, "academic_write")) {
      return fail("permission_academique_requise", 403);
    }
    if (method === "GET" && rest.length === 1) {
      return ok({ academic_years: state.academicYears });
    }
    if (method === "POST" && rest.length === 1) {
      const label = typeof body.label === "string" ? body.label.trim() : "";
      if (!/^\d{4}-\d{4}$/.test(label) || !body.start_date || !body.end_date) {
        return fail("champs_invalides");
      }
      if (state.academicYears.some((row) => row.label === label)) {
        return fail("annee_deja_existante", 409);
      }
      if (body.is_current === true) {
        for (const row of state.academicYears) row.is_current = false;
      }
      const row: Row = {
        id: nextDemoId(state, "demo1-year"),
        label,
        start_date: body.start_date,
        end_date: body.end_date,
        is_current: body.is_current === true,
        created_at: nowIso(state),
      };
      state.academicYears.push(row);
      logActivity(state, actor, "INSERT", "academic_years", row.id);
      return ok({ academic_year: row }, 201);
    }
    if (method === "PATCH" && rest[1]) {
      const row = state.academicYears.find((item) => item.id === rest[1]);
      if (!row) return fail("annee_introuvable", 404);
      if (body.is_current === true) {
        for (const other of state.academicYears) other.is_current = other.id === row.id;
      } else if (body.is_current === false) {
        row.is_current = false;
      }
      if (typeof body.start_date === "string") row.start_date = body.start_date;
      if (typeof body.end_date === "string") row.end_date = body.end_date;
      logActivity(state, actor, "UPDATE", "academic_years", row.id);
      return ok({ academic_year: row });
    }
    return fail("methode_non_autorisee", 405);
  }

  if (head === "reports") {
    return ok({ ok: true, demo: true });
  }

  // Collections structure LMD génériques (AcademicStructureWorkspace).
  const collectionSpec = COLLECTION_KEYS[head];
  if (collectionSpec && rest.length === 1) {
    const rows = (state.collections[head] ??= []);
    if (method === "GET") {
      let filtered = rows;
      for (const key of ["academic_year_id", "program_id", "curriculum_version_id"]) {
        const value = params.get(key);
        if (value) filtered = filtered.filter((row) => row[key] === value);
      }
      return ok({ [collectionSpec.key]: filtered });
    }
    if (method === "POST") {
      const row: Row = { id: nextDemoId(state, `demo1-${head}`), is_active: true, ...body };
      rows.push(row);
      if (head === "programs") state.programs.push(row);
      if (head === "academic-years") state.academicYears.push(row);
      return ok({ [collectionSpec.singular]: row }, 201);
    }
  }

  return fail("route_demo_introuvable", 404);
}
