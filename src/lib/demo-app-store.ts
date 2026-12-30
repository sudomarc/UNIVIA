/**
 * État fictif unique de la démo parité app (/demo/etablissement-1).
 *
 * La démo rend les mêmes composants que l'application (SchoolShell,
 * workspaces de src/components/schools/) ; leurs appels /api/* sont
 * interceptés localement et répondus depuis cet état partagé entre
 * rôles (voir demo-app-api.ts). Aucun appel réseau réel, aucune donnée
 * réelle : tout est synthétique, dérivé des fixtures demo1 existantes.
 * Une mutation d'un rôle école (encaissement comptabilité, approbation
 * Direction, pointage…) modifie cet état ; étudiant et parent sont en
 * lecture seule (décision 2026-12-23) et voient le résultat, donc la vision des autres
 * rôles quand on change de rôle dans le sélecteur.
 */
import {
  DEMO1_FINANCE_EXPENSES,
  DEMO1_FINANCE_PAYMENTS,
  DEMO1_INITIAL_ATTENDANCE,
  DEMO1_INITIAL_CLASSES,
  DEMO1_INITIAL_COURSES,
  DEMO1_INITIAL_STUDENTS,
  DEMO1_INITIAL_USERS,
  DEMO1_SCHOOL_NAME,
} from "./demo1-fixtures.ts";
import { schoolInstant } from "./time.ts";
import type { SchoolRole } from "./school-permissions.ts";
import { DEFAULT_LOCALIZATION, type LocalizationDefaults } from "./localization.ts";
import type { SettingsHubData } from "./settings-hub.ts";

export const DEMO_SLUG = "etablissement-1";
export const DEMO_SCHOOL_NAME = DEMO1_SCHOOL_NAME;

export type DemoActor = SchoolRole | "student" | "guardian" | "candidate";

export type Row = Record<string, unknown> & { id: string };

export type DemoState = {
  today: string;
  weekday: number;
  classes: Row[];
  students: Row[];
  teachers: Row[];
  courses: Row[];
  members: Row[];
  fees: Row[];
  payments: Row[];
  expenses: Row[];
  attendance: Row[];
  actionRequests: Row[];
  notifications: Row[];
  notificationPreferences: Record<string, Row>;
  applications: Row[];
  catalogue: Row[];
  programs: Row[];
  academicYears: Row[];
  tickets: Row[];
  incidents: Row[];
  paymentMethods: Row[];
  feeSchedules: Row[];
  scholarships: Row[];
  scholarshipDocuments: Row[];
  installments: Row[];
  installmentPlanChanges: Row[];
  lessonLogs: Row[];
  teachingSessions: Row[];
  enrollments: Row[];
  gradeTasks: Row[];
  results: Row[];
  progressions: Row[];
  collections: Record<string, Row[]>;
  announcements: Row[];
  cashClosures: Row[];
  activity: Row[];
  candidateNotifications: Row[];
  /** Hub Paramètres démo : profil établissement + localisation persistés. */
  schoolProfile: {
    name: string;
    contact_email: string | null;
    phone: string | null;
    address: string | null;
    website: string | null;
    logo_url: string | null;
  };
  localization: LocalizationDefaults;
  seq: number;
};

/** Identité fictive de chaque rôle du sélecteur démo. */
export const DEMO_ACTORS: Record<
  DemoActor,
  { userId: string; name: string; email: string; label: string }
> = {
  director: { userId: "demo1-user-director", name: "Aminata Diallo", email: "direction@demo1.univia.test", label: "Direction" },
  admin: { userId: "demo1-user-admin", name: "Mamadou Camara", email: "admin@demo1.univia.test", label: "Administrateur" },
  registrar: { userId: "demo1-user-registrar", name: "Fatoumata Bah", email: "scolarite@demo1.univia.test", label: "Scolarité" },
  accountant: { userId: "demo1-user-accountant", name: "Ibrahima Barry", email: "comptabilite@demo1.univia.test", label: "Comptabilité" },
  teacher: { userId: "demo1-user-teacher", name: "Aminata Bah", email: "enseignant@demo1.univia.test", label: "Enseignant" },
  admissions: { userId: "demo1-user-admissions", name: "Mariama Sow", email: "admissions@demo1.univia.test", label: "Admissions" },
  attendance_agent: { userId: "demo1-user-agent", name: "Sékou Camara", email: "pointage@demo1.univia.test", label: "Agent de pointage" },
  student: { userId: "demo1-student-user-001", name: "Mamadou Diallo", email: "d1-26-001@demo1.univia.test", label: "Étudiant" },
  guardian: { userId: "demo1-guardian-user-001", name: "Mariama Diallo", email: "parent@demo1.univia.test", label: "Parent" },
  candidate: { userId: "demo1-candidate-001", name: "Nènè Barry", email: "candidat@demo1.univia.test", label: "Candidat" },
};

export const DEMO_STUDENT_ID = "demo1-student-001";
export const DEMO_TEACHER_ID = "demo1-teacher-aminata-bah";

const DAY_NUMBER: Record<string, number> = {
  Dimanche: 0, Lundi: 1, Mardi: 2, Mercredi: 3, Jeudi: 4, Vendredi: 5, Samedi: 6,
};

function shiftDate(iso: string, days: number): string {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function at(iso: string, time: string): string {
  return `${iso}T${time}:00.000Z`;
}

export function createDemoState(now: Date = new Date()): DemoState {
  const instant = schoolInstant(now);
  const today = instant.jour;
  const weekday = instant.jourSemaine;

  const classes: Row[] = DEMO1_INITIAL_CLASSES.map((item) => ({
    id: item.id,
    nom: item.name,
    niveau: item.level,
    option: item.program,
    capacity: item.capacity,
    archived_at: null,
  }));

  const students: Row[] = DEMO1_INITIAL_STUDENTS.map((student) => ({
    id: student.id,
    nom: student.lastName,
    prenom: student.firstName,
    code_qr: `DEMO-QR-${student.matricule}`,
    matricule: student.matricule,
    classe_id: student.classId,
    email: `${student.matricule.toLowerCase()}@demo1.univia.test`,
    telephone: null,
    archived_at: null,
    created_at: at(shiftDate(today, -60), "09:00"),
    photo_url: student.photo,
  }));

  const teacherNames = [...new Set(DEMO1_INITIAL_COURSES.map((course) => course.teacher))];
  const teachers: Row[] = teacherNames.map((name) => {
    const [prenom, ...rest] = name.split(" ");
    return {
      id: `demo1-teacher-${name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z]+/g, "-")}`,
      nom: rest.join(" "),
      prenom,
      email: `${name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z]+/g, ".")}@demo1.univia.test`,
      telephone: null,
      hourly_rate_gnf: 50000,
    };
  });
  const teacherIdByName = new Map(
    teachers.map((teacher) => [`${teacher.prenom} ${teacher.nom}`, teacher.id])
  );

  // Un cours par classe a lieu aujourd'hui, quel que soit le jour de la
  // visite, pour que « Aujourd'hui » et les présences soient vivants.
  const seenClass = new Set<string>();
  const courses: Row[] = DEMO1_INITIAL_COURSES.map((course) => {
    const isFirstOfClass = !seenClass.has(course.classId);
    seenClass.add(course.classId);
    return {
      id: course.id,
      nom: course.name,
      classe_id: course.classId,
      teacher_id: teacherIdByName.get(course.teacher) ?? null,
      jour_semaine: isFirstOfClass ? weekday : (DAY_NUMBER[course.day] ?? 1),
      heure_debut: course.start,
      heure_fin: course.end,
      salle: course.room,
      archived_at: null,
    };
  });

  const members: Row[] = [
    ...DEMO1_INITIAL_USERS.map((user) => ({
      id: `member-${user.id}`,
      user_id: user.id,
      email: user.email,
      full_name: user.name,
      role: user.role,
      status: "active",
      teacher_id: user.role === "teacher" ? DEMO_TEACHER_ID : null,
      created_at: at(shiftDate(today, -90), "09:00"),
      last_sign_in_at: at(today, "07:30"),
    })),
    {
      id: "member-demo1-user-admissions",
      user_id: "demo1-user-admissions",
      email: DEMO_ACTORS.admissions.email,
      full_name: DEMO_ACTORS.admissions.name,
      role: "admissions",
      status: "active",
      teacher_id: null,
      created_at: at(shiftDate(today, -80), "09:00"),
      last_sign_in_at: at(today, "07:45"),
    },
    {
      id: "member-demo1-user-agent",
      user_id: "demo1-user-agent",
      email: DEMO_ACTORS.attendance_agent.email,
      full_name: DEMO_ACTORS.attendance_agent.name,
      role: "attendance_agent",
      status: "active",
      teacher_id: null,
      created_at: at(shiftDate(today, -70), "09:00"),
      last_sign_in_at: at(today, "07:15"),
    },
  ];

  const fees: Row[] = classes.flatMap((classe, index) => [
    {
      id: `demo1-fee-${classe.id}-t1`,
      classe_id: classe.id,
      libelle: "Frais de scolarité — tranche 1",
      annee_scolaire: "2026-2027",
      montant_gnf: 1500000 + index * 250000,
      echeance: shiftDate(today, -12),
      created_at: at(shiftDate(today, -90), "09:00"),
    },
    {
      id: `demo1-fee-${classe.id}-t2`,
      classe_id: classe.id,
      libelle: "Frais de scolarité — tranche 2",
      annee_scolaire: "2026-2027",
      montant_gnf: 1000000 + index * 250000,
      echeance: shiftDate(today, 80),
      created_at: at(shiftDate(today, -90), "09:00"),
    },
  ]);
  const feeForStudent = (studentId: string) => {
    const student = students.find((item) => item.id === studentId);
    return fees.find((fee) => fee.classe_id === student?.classe_id) ?? fees[0];
  };

  const payments: Row[] = [
    ...DEMO1_FINANCE_PAYMENTS.map((payment, index) => ({
      id: payment.id,
      student_id: payment.studentId,
      fee_id: feeForStudent(payment.studentId).id,
      montant_gnf: payment.amountGnf,
      recu_le: shiftDate(today, -10 - index * 18),
      validation_status: "validated",
      rejection_reason: null,
      note: payment.label,
    })),
    {
      id: "demo1-payment-pending-001",
      student_id: "demo1-student-005",
      fee_id: feeForStudent("demo1-student-005").id,
      montant_gnf: 1000000,
      recu_le: shiftDate(today, -1),
      validation_status: "pending",
      rejection_reason: null,
      note: "Virement présenté au guichet, à vérifier (démo)",
    },
    {
      id: "demo1-payment-pending-002",
      student_id: "demo1-student-006",
      fee_id: feeForStudent("demo1-student-006").id,
      montant_gnf: 750000,
      recu_le: today,
      validation_status: "pending",
      rejection_reason: null,
      note: "Dépôt espèces à vérifier (démo)",
    },
    {
      id: "demo1-payment-pending-003",
      student_id: DEMO_STUDENT_ID,
      fee_id: feeForStudent(DEMO_STUDENT_ID).id,
      montant_gnf: 500000,
      recu_le: today,
      validation_status: "pending",
      rejection_reason: null,
      note: "Encaissement guichet en attente de validation (démo)",
    },
    {
      id: "demo1-payment-legacy-001",
      student_id: "demo1-student-007",
      fee_id: feeForStudent("demo1-student-007").id,
      montant_gnf: 500000,
      recu_le: shiftDate(today, -75),
      validation_status: "legacy",
      rejection_reason: null,
      note: "Paiement historique repris (démo)",
    },
    {
      id: "demo1-payment-rejected-001",
      student_id: "demo1-student-008",
      fee_id: feeForStudent("demo1-student-008").id,
      montant_gnf: 300000,
      recu_le: shiftDate(today, -6),
      validation_status: "rejected",
      rejection_reason: "Référence de virement illisible (démo)",
      note: null,
    },
  ];

  const expenses: Row[] = DEMO1_FINANCE_EXPENSES.map((expense, index) => ({
    id: expense.id,
    libelle: expense.label,
    categorie: index === 0 ? "fournitures" : "entretien",
    montant_gnf: expense.amountGnf,
    date_depense: shiftDate(today, -8 - index * 22),
    note: expense.reference,
  }));

  const attendance: Row[] = DEMO1_INITIAL_ATTENDANCE.map((entry) => ({
    id: entry.id,
    student_id: entry.studentId,
    course_id: entry.courseId,
    scanned_at: at(today, "08:05"),
    statut: entry.status === "pending" ? "retard" : entry.status,
    motif: entry.source === "qr" ? "Scan QR (démo)" : "Saisie manuelle (démo)",
    source: entry.source,
  }));

  const programs: Row[] = [
    { id: "demo1-program-gestion", department_id: "demo1-dept-gestion", lmd_level_id: "demo1-lmd-l", name: "Licence Gestion", code: "L-GEST", degree_type: "Licence", accreditor: null, structure_model: "lmd", standard_duration_semesters: 6, duration_periods: 6, total_credits: 180, credits_required: 180, is_active: true },
    { id: "demo1-program-droit", department_id: "demo1-dept-droit", lmd_level_id: "demo1-lmd-l", name: "Licence Droit", code: "L-DROIT", degree_type: "Licence", accreditor: null, structure_model: "lmd", standard_duration_semesters: 6, duration_periods: 6, total_credits: 180, credits_required: 180, is_active: true },
    { id: "demo1-program-finance", department_id: "demo1-dept-gestion", lmd_level_id: "demo1-lmd-m", name: "Master Finance", code: "M-FIN", degree_type: "Master", accreditor: null, structure_model: "lmd", standard_duration_semesters: 4, duration_periods: 4, total_credits: 120, credits_required: 120, is_active: true },
  ];
  const academicYears: Row[] = [
    { id: "demo1-year-2026", label: "2026-2027", start_date: "2026-10-01", end_date: "2027-07-31", is_current: true },
  ];

  const catalogue: Row[] = programs.map((program, index) => ({
    id: `demo1-catalogue-${program.id}`,
    program_id: program.id,
    academic_year_id: "demo1-year-2026",
    etat: index < 2 ? "ouvert" : "non_publie",
    is_published: index < 2,
    publication_version: index < 2 ? 1 : 0,
    published_at: index < 2 ? at(shiftDate(today, -30), "09:00") : null,
    application_opens_at: at(shiftDate(today, -30), "09:00"),
    application_closes_at: at(shiftDate(today, 45), "23:59"),
    max_applications: 120,
    application_fee_gnf: 100000,
    required_documents: ["piece_identite", "diplome_bac", "releve_notes"],
    prerequisites: "Baccalauréat ou équivalent (démo)",
    contact_email: "admissions@demo1.univia.test",
    contact_phone: null,
  }));

  const candidateRows = [
    { id: DEMO_ACTORS.candidate.userId, full_name: DEMO_ACTORS.candidate.name, email: DEMO_ACTORS.candidate.email, phone: null, date_of_birth: null, nationality: "Guinéenne" },
    { id: "demo1-candidate-002", full_name: "Alpha Barry", email: "alpha.barry@demo1.univia.test", phone: null, date_of_birth: null, nationality: "Guinéenne" },
    { id: "demo1-candidate-003", full_name: "Kadiatou Sylla", email: "kadiatou.sylla@demo1.univia.test", phone: null, date_of_birth: null, nationality: "Guinéenne" },
    { id: "demo1-candidate-004", full_name: "Mohamed Condé", email: "mohamed.conde@demo1.univia.test", phone: null, date_of_birth: null, nationality: "Guinéenne" },
    { id: "demo1-candidate-005", full_name: "Hawa Camara", email: "hawa.camara@demo1.univia.test", phone: null, date_of_birth: null, nationality: "Guinéenne" },
  ];
  const applicationStatuses = ["submitted", "under_review", "additional_docs_requested", "submitted", "accepted"];
  const applications: Row[] = candidateRows.map((candidate, index) => ({
    id: `demo1-application-00${index + 1}`,
    reference: `CAND-DEMO-00${index + 1}`,
    status: applicationStatuses[index],
    candidate_id: candidate.id,
    candidate,
    candidates: candidate,
    admission_program_id: catalogue[index % 2].id,
    program_id: programs[index % 2].id,
    form_data: { program_name: programs[index % 2].name, academic_year: "2026-2027", school: DEMO_SCHOOL_NAME },
    admin_notes: null,
    decision_reason: index === 4 ? "Dossier complet, moyenne satisfaisante (démo)." : null,
    submitted_at: at(shiftDate(today, -5 - index * 3), "10:00"),
    reviewed_at: index > 0 ? at(shiftDate(today, -3), "11:00") : null,
    decided_at: index === 4 ? at(shiftDate(today, -2), "11:00") : null,
    converted_at: null,
    additional_docs_deadline: index === 2 ? shiftDate(today, 10) : null,
    application_documents: [
      {
        id: `demo1-appdoc-00${index + 1}-1`,
        application_id: `demo1-application-00${index + 1}`,
        document_type: "piece_identite",
        file_name: "piece-identite-demo.pdf",
        file_size: 120000,
        mime_type: "application/pdf",
        uploaded_at: at(shiftDate(today, -5 - index * 3), "10:05"),
        verified: index !== 2,
        verification_status: index === 2 ? "pending" : "verified",
        rejection_reason: null,
      },
    ],
    application_events: [
      {
        id: `demo1-appevent-00${index + 1}-1`,
        event_type: "submitted",
        actor_id: candidate.id,
        actor_role: "candidate",
        reason: null,
        description: "Candidature soumise (démo)",
        created_at: at(shiftDate(today, -5 - index * 3), "10:00"),
      },
    ],
  }));

  const action = (
    id: string,
    type: string,
    requester: DemoActor,
    handler: SchoolRole,
    title: string,
    details: string,
    amount: number | null,
    daysAgo: number,
    studentId: string | null = null
  ): Row => ({
    id,
    school_id: "demo1-school",
    type,
    status: "pending",
    requester_user_id: DEMO_ACTORS[requester].userId,
    requester_role: requester,
    handler_role: handler,
    student_id: studentId,
    title,
    details,
    amount_gnf: amount,
    attachment_ref: null,
    decision_reason: null,
    decided_by: null,
    decided_at: null,
    created_at: at(shiftDate(today, -daysAgo), "09:30"),
    updated_at: at(shiftDate(today, -daysAgo), "09:30"),
  });

  const actionRequests: Row[] = [
    action("demo1-action-scholarship", "scholarship_approval", "registrar", "director", "Bourse mérite — Aïssatou Bah", "Réduction de 500 000 GNF proposée pour résultats excellents (démo).", 500000, 2, "demo1-student-002"),
    action("demo1-action-discount", "fee_discount", "accountant", "director", "Remise de frais — Mamadou Diallo", "Remise de 250 000 GNF sur la tranche 2, situation familiale (démo).", 250000, 1, DEMO_STUDENT_ID),
    action("demo1-action-expense", "expense_approval", "accountant", "director", "Achat de vidéoprojecteur", "Dépense d'équipement à approuver avant commande (démo).", 3500000, 3),
    action("demo1-action-leave", "leave_request", "teacher", "director", "Congé — Aminata Bah", "Deux jours pour raison familiale, cours reportés (démo).", null, 1),
    action("demo1-action-deliberation", "deliberation_validation", "registrar", "director", "Délibérations Licence 1 Gestion", "Résultats du semestre prêts à valider avant publication (démo).", null, 0),
    action("demo1-action-schedule", "schedule_change", "teacher", "registrar", "Changement d'horaire — Droit constitutionnel", "Décaler le cours du vendredi après-midi (démo).", null, 1),
    action("demo1-action-alert", "student_alert", "teacher", "registrar", "Signalement — Mamadou Diallo", "Absences répétées signalées par l'enseignant, suivi à décider (démo).", null, 2, DEMO_STUDENT_ID),
    action("demo1-action-room", "room_change", "teacher", "registrar", "Changement de salle — Comptabilité générale", "La salle A-201 est trop petite pour la Licence 1 Gestion (démo).", null, 0),
    action("demo1-action-candidate-docs", "application_completion", "candidate", "admissions", "Dossier candidat complété", "Pièce d'identité ajoutée au dossier CAND-DEMO-001 (démo).", null, 0),
    action("demo1-action-candidate-fee", "application_fee_declaration", "candidate", "accountant", "Frais de dossier déclarés", "100 000 GNF de frais de dossier déclarés par le candidat (démo).", 100000, 0),
  ];

  const notification = (
    id: string,
    recipient: DemoActor,
    title: string,
    body: string,
    actionUrl: string,
    daysAgo: number
  ): Row => ({
    id,
    recipient_user_id: DEMO_ACTORS[recipient].userId,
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
    sent_at: at(shiftDate(today, -daysAgo), "08:00"),
    read_at: null,
    created_at: at(shiftDate(today, -daysAgo), "08:00"),
  });

  const notifications: Row[] = [
    notification("demo1-notif-director-1", "director", "Demandes en attente", "Bourse, remise et dépense attendent votre décision (démo).", `/${DEMO_SLUG}/dashboard`, 0),
    notification("demo1-notif-accountant-1", "accountant", "Paiements à valider", "Deux paiements sont en attente de validation (démo).", `/${DEMO_SLUG}/accounting`, 0),
    notification("demo1-notif-registrar-1", "registrar", "Dossiers à traiter", "Inscriptions et notes soumises en attente (démo).", `/${DEMO_SLUG}/scolarite`, 1),
    notification("demo1-notif-teacher-1", "teacher", "Cours du jour", "Comptabilité générale, salle A-201 (démo).", `/${DEMO_SLUG}/school-life`, 0),
    notification("demo1-notif-admissions-1", "admissions", "Candidatures à examiner", "Des dossiers soumis attendent un examen (démo).", `/${DEMO_SLUG}/admissions`, 0),
    notification("demo1-notif-student-1", "student", "Paiement validé", "Votre tranche 1 est validée (démo).", `/${DEMO_SLUG}/student-portal`, 3),
    notification("demo1-notif-guardian-1", "guardian", "Présence du jour", "Le rapport mensuel de présence de votre enfant est consultable (démo).", `/${DEMO_SLUG}/guardian/monthly-reports`, 1),
  ];

  const collections: Record<string, Row[]> = {
    faculties: [
      { id: "demo1-faculty-gestion", name: "Sciences de gestion", code: "SG", description: null, is_active: true },
      { id: "demo1-faculty-droit", name: "Droit", code: "DR", description: null, is_active: true },
    ],
    departments: [
      { id: "demo1-dept-gestion", faculty_id: "demo1-faculty-gestion", name: "Gestion", code: "GEST", head_teacher_id: null, is_active: true },
      { id: "demo1-dept-droit", faculty_id: "demo1-faculty-droit", name: "Droit privé", code: "DPR", head_teacher_id: null, is_active: true },
    ],
    "lmd-levels": [
      { id: "demo1-lmd-l", name: "Licence", code: "L", cycle_order: 1, standard_duration_years: 3 },
      { id: "demo1-lmd-m", name: "Master", code: "M", cycle_order: 2, standard_duration_years: 2 },
    ],
    programs,
    "academic-years": academicYears,
    "academic-cycles": [
      { id: "demo1-cycle-licence", code: "LIC", name: "Cycle Licence", structure_model: "lmd", sort_order: 1, is_active: true },
    ],
    "academic-levels": [
      { id: "demo1-level-l1", cycle_id: "demo1-cycle-licence", program_id: "demo1-program-gestion", code: "L1", name: "Licence 1", sort_order: 1, duration_periods: 2, credits_required: 60, is_active: true },
      { id: "demo1-level-l2", cycle_id: "demo1-cycle-licence", program_id: "demo1-program-gestion", code: "L2", name: "Licence 2", sort_order: 2, duration_periods: 2, credits_required: 60, is_active: true },
    ],
    semesters: [
      { id: "demo1-semester-1", academic_year_id: "demo1-year-2026", number: 1, label: "Semestre 1", start_date: "2026-10-01", end_date: "2027-02-28", exam_start_date: null, exam_end_date: null },
      { id: "demo1-semester-2", academic_year_id: "demo1-year-2026", number: 2, label: "Semestre 2", start_date: "2027-03-01", end_date: "2027-07-31", exam_start_date: null, exam_end_date: null },
    ],
    "academic-periods": [
      { id: "demo1-period-s1", academic_year_id: "demo1-year-2026", program_id: "demo1-program-gestion", level_id: "demo1-level-l1", code: "S1", label: "Semestre 1", period_type: "semester", sequence: 1, start_date: "2026-10-01", end_date: "2027-02-28", is_active: true },
    ],
    "student-groups": classes.map((classe) => ({
      id: `demo1-group-${classe.id}`,
      academic_year_id: "demo1-year-2026",
      program_id: "demo1-program-gestion",
      level_id: "demo1-level-l1",
      curriculum_version_id: "demo1-version-1",
      code: String(classe.nom).slice(0, 12),
      name: classe.nom,
      capacity: classe.capacity,
      is_active: true,
    })),
    "teaching-assignments": courses.map((course) => ({
      id: `demo1-assignment-${course.id}`,
      academic_year_id: "demo1-year-2026",
      teacher_id: course.teacher_id,
      ue_id: "demo1-ue-compta",
      ec_id: null,
      academic_period_id: "demo1-period-s1",
      hours_cm: 24,
      hours_td: 12,
      hours_tp: 0,
      assignment_role: "responsible",
      is_active: true,
      starts_on: "2026-10-01",
      ends_on: "2027-07-31",
      closed_at: null,
      label: course.nom,
    })),
    "curriculum-versions": [
      { id: "demo1-version-1", program_id: "demo1-program-gestion", version: "V1", academic_year_id: "demo1-year-2026", effective_from: "2026-10-01", effective_to: null, total_credits: 180, is_published: true },
    ],
    ues: [
      { id: "demo1-ue-compta", curriculum_version_id: "demo1-version-1", semester_id: "demo1-semester-1", code: "UE-CPT1", name: "Comptabilité", credits: 6, is_mandatory: true, department_id: "demo1-dept-gestion", coordinator_teacher_id: DEMO_TEACHER_ID, description: null },
      { id: "demo1-ue-eco", curriculum_version_id: "demo1-version-1", semester_id: "demo1-semester-1", code: "UE-ECO1", name: "Économie", credits: 6, is_mandatory: true, department_id: "demo1-dept-gestion", coordinator_teacher_id: null, description: null },
    ],
    "academic-rules": [
      { id: "demo1-rule-1", school_id: "demo1-school", program_id: "demo1-program-gestion", curriculum_version_id: "demo1-version-1", academic_year_id: "demo1-year-2026", is_active: true, allow_credit_compensation: true, compensation_threshold: 10, max_compensated_credits: 12, allow_makeup_exams: true, makeup_grade_cap: 10, allow_repeat_year: true, max_repeat_count: 2, min_credits_to_progress: 48, require_all_mandatory_ue: false, ue_validation_threshold: 10, ec_validation_threshold: 8, enrollment_deadline_days: 30, grade_submission_deadline_days: 14 },
    ],
    "assessment-components": [
      { id: "demo1-component-cc", code: "CC1", label: "Contrôle continu — Comptabilité générale", assessmentType: "controle_continu", maxScore: 20, ueId: "demo1-ue-compta", ecId: null, ueLabel: "UE-CPT1 · Comptabilité" },
    ],
  };

  return {
    today,
    weekday,
    classes,
    students,
    teachers,
    courses,
    members,
    fees,
    payments,
    expenses,
    attendance,
    actionRequests,
    notifications,
    notificationPreferences: {},
    applications,
    catalogue,
    programs,
    academicYears,
    tickets: [
      { id: "demo1-ticket-001", reference: "SUP-DEMO-001", category: "technique", priority: "P2", status: "open", subject: "Scanner QR lent à l'entrée (démo)", description: "Le pointage du matin prend plus de temps que d'habitude.", created_at: at(shiftDate(today, -2), "08:30") },
      { id: "demo1-ticket-002", reference: "SUP-DEMO-002", category: "produit", priority: "P3", status: "in_progress", subject: "Export des présences par classe (démo)", description: "Demande d'export filtré par classe.", created_at: at(shiftDate(today, -5), "10:00") },
    ],
    incidents: [
      { id: "demo1-incident-001", reference: "INC-DEMO-001", severity: "SEV-3", status: "monitoring", summary: "Latence ponctuelle le matin (démo)", impact: "Pointage ralenti quelques minutes.", detected_at: at(shiftDate(today, -1), "07:50") },
    ],
    paymentMethods: [
      { id: "demo1-paymethod-especes", name: "Espèces", type: "cash", is_active: true, updated_at: at(shiftDate(today, -20), "09:00") },
      { id: "demo1-paymethod-virement", name: "Virement bancaire", type: "bank_transfer", is_active: true, updated_at: at(shiftDate(today, -20), "09:00") },
      { id: "demo1-paymethod-Orange", name: "Orange Money", type: "mobile_money", is_active: false, updated_at: at(shiftDate(today, -20), "09:00") },
    ],
    feeSchedules: [
      {
        id: "demo1-schedule-1",
        version: 1,
        status: "published",
        published_at: at(shiftDate(today, -40), "09:00"),
        fee_schedule_items: fees.slice(0, 2).map((fee) => ({
          id: `item-${fee.id}`,
          libelle: fee.libelle,
          category: "mandatory",
          montant_gnf: fee.montant_gnf,
          echeance: fee.echeance,
        })),
      },
    ],
    scholarships: [
      { id: "demo1-scholarship-001", kind: "bourse", status: "active", reason: "Bourse d'excellence (démo)", student_id: "demo1-student-004", percentage: null, amount_gnf: 500000, valid_from: null, valid_to: null, funder: null, revision: 1, supersedes_id: null, superseded_by_id: null, modification_reason: null, created_at: at(shiftDate(today, -25), "09:00") },
    ],
    installments: [0, 1, 2].map((index) => {
      const fee = feeForStudent(DEMO_STUDENT_ID);
      const total = Number(fee.montant_gnf);
      return {
        id: `demo1-installment-00${index + 1}`,
        student_id: DEMO_STUDENT_ID,
        fee_id: fee.id,
        installment_number: index + 1,
        total_installments: 3,
        amount_gnf: Math.floor(total / 3) + (index === 0 ? total % 3 : 0),
        due_date: shiftDate(today, 15 + index * 30),
        status: "pending",
        plan_revision: 1,
        change_reason: null,
        changed_by: null,
        changed_at: null,
      };
    }),
    installmentPlanChanges: [],
    scholarshipDocuments: [
      { id: "demo1-schdoc-001", scholarship_id: "demo1-scholarship-001", file_name: "decision-bourse-demo.pdf", mime_type: "application/pdf", size_bytes: 90000, created_at: at(shiftDate(today, -25), "09:05") },
    ],
    lessonLogs: [
      {
        id: "demo1-lesson-001",
        teaching_assignment_id: "demo1-assignment-demo1-course-compta-1",
        session_date: shiftDate(today, -7),
        title: "Le bilan comptable",
        content: "Présentation du bilan et exercices d'application (démo).",
        syllabus_progress_percent: 35,
        resources: [],
        status: "published",
        created_at: at(shiftDate(today, -7), "12:00"),
      },
    ],
    teachingSessions: courses.slice(0, 4).map((course, index) => ({
      id: `demo1-session-00${index + 1}`,
      teaching_assignment_id: `demo1-assignment-${course.id}`,
      teacher_id: course.teacher_id,
      student_group_id: `demo1-group-${course.classe_id}`,
      room: course.salle,
      room_capacity: 40,
      starts_at: at(shiftDate(today, index), String(course.heure_debut)),
      ends_at: at(shiftDate(today, index), String(course.heure_fin)),
      status: "scheduled",
      cancel_reason: null,
      recurrence_key: null,
      recurrence_index: null,
    })),
    enrollments: [
      { id: "demo1-enrollment-001", student_id: "demo1-student-003", enrollment_number: "INS-DEMO-003", status: "pending", created_at: at(shiftDate(today, -2), "09:00") },
      { id: "demo1-enrollment-002", student_id: "demo1-student-011", enrollment_number: "INS-DEMO-011", status: "draft", created_at: at(shiftDate(today, -1), "09:00") },
    ],
    gradeTasks: [
      { id: "demo1-grade-published", student_id: DEMO_STUDENT_ID, score: 12, status: "published", revision: 1, supersedes_id: null, correction_reason: null, entered_by: "demo1-user-teacher", created_at: at(shiftDate(today, -45), "15:00") },
      { id: "demo1-grade-001", student_id: DEMO_STUDENT_ID, score: 14.5, status: "submitted", revision: 1, supersedes_id: null, correction_reason: null, entered_by: "demo1-user-teacher", created_at: at(shiftDate(today, -1), "15:00") },
      { id: "demo1-grade-002", student_id: "demo1-student-008", score: 11, status: "submitted", created_at: at(shiftDate(today, -1), "15:10") },
    ],
    results: [
      { id: "demo1-result-001", student_id: "demo1-student-002", status: "calculated", average: 15.2, decision: "admis", credits_earned: 30, academic_year_id: "demo1-year-2026", academic_rule_id: "demo1-rule-1", path_id: "demo1-path-002", created_at: at(shiftDate(today, -3), "09:00") },
      { id: "demo1-result-002", student_id: DEMO_STUDENT_ID, status: "validated", average: 13.8, decision: "admis", credits_earned: 30, academic_year_id: "demo1-year-2026", academic_rule_id: "demo1-rule-1", path_id: "demo1-path-001", created_at: at(shiftDate(today, -4), "09:00") },
      { id: "demo1-result-003", student_id: "demo1-student-004", status: "published", average: 16.1, decision: "admis", credits_earned: 30, academic_year_id: "demo1-year-2026", academic_rule_id: "demo1-rule-1", path_id: "demo1-path-004", created_at: at(shiftDate(today, -20), "09:00"), published_at: at(shiftDate(today, -20), "09:00") },
      { id: "demo1-result-004", student_id: DEMO_STUDENT_ID, status: "published", average: 12.9, decision: "admis", credits_earned: 30, academic_year_id: "demo1-year-2026", academic_rule_id: "demo1-rule-1", path_id: "demo1-path-001", created_at: at(shiftDate(today, -45), "09:00"), published_at: at(shiftDate(today, -45), "09:00") },
    ],
    progressions: [],
    cashClosures: [],
    collections,
    announcements: [
      { id: "demo1-announcement-001", title: "Rentrée et emploi du temps (démo)", body: "Les emplois du temps de la semaine sont affichés à la scolarité.", audience: "guardians", status: "published", published_at: at(shiftDate(today, -2), "08:00"), created_at: at(shiftDate(today, -2), "08:00") },
      { id: "demo1-announcement-002", title: "Résultats publiés (démo)", body: "Les résultats publiés sont consultables dans l'espace parents.", audience: "guardians", status: "published", published_at: at(shiftDate(today, -5), "08:00"), created_at: at(shiftDate(today, -5), "08:00") },
    ],
    activity: [
      { id: "demo1-activity-1", actor_role: "accountant", action: "UPDATE", entity_table: "payments", entity_id: "demo1-payment-001", created_at: at(shiftDate(today, -1), "16:00") },
      { id: "demo1-activity-2", actor_role: "registrar", action: "INSERT", entity_table: "students", entity_id: "demo1-student-012", created_at: at(shiftDate(today, -2), "10:00") },
      { id: "demo1-activity-3", actor_role: "admissions", action: "UPDATE", entity_table: "applications", entity_id: "demo1-application-005", created_at: at(shiftDate(today, -2), "11:00") },
    ],
    candidateNotifications: [
      { id: "demo1-candnotif-1", candidate_id: DEMO_ACTORS.candidate.userId, title: "Candidature reçue", message: "Votre dossier CAND-DEMO-001 est en cours d'examen (démo).", is_read: false, created_at: at(shiftDate(today, -4), "10:00") },
    ],
    schoolProfile: {
      name: DEMO_SCHOOL_NAME,
      contact_email: "contact@demo1.univia.test",
      phone: "+224 620 00 00 00",
      address: "Kaloum, Conakry (démo)",
      website: null,
      logo_url: null,
    },
    localization: { ...DEFAULT_LOCALIZATION },
    seq: 100,
  };
}

export function nextDemoId(state: DemoState, prefix: string): string {
  state.seq += 1;
  return `${prefix}-${state.seq}`;
}

export function studentName(state: DemoState, studentId: unknown): string {
  const student = state.students.find((item) => item.id === studentId);
  return student ? [student.prenom, student.nom].filter(Boolean).join(" ") : "Étudiant introuvable";
}

export function className(state: DemoState, classeId: unknown): string {
  return String(state.classes.find((item) => item.id === classeId)?.nom ?? "Classe");
}

/** Encaissés = validés ou historiques uniquement, comme l'app (#302). */
export function demoCollected(state: DemoState): number {
  return state.payments
    .filter((payment) => payment.validation_status === "validated" || payment.validation_status === "legacy")
    .reduce((sum, payment) => sum + Number(payment.montant_gnf ?? 0), 0);
}

export function demoExpensesTotal(state: DemoState): number {
  return state.expenses
    .filter((expense) => !expense.cancelled_at)
    .reduce((sum, expense) => sum + Number(expense.montant_gnf ?? 0), 0);
}

export function demoScheduledFees(state: DemoState): number {
  return state.fees.reduce((sum, fee) => sum + Number(fee.montant_gnf ?? 0), 0);
}

/**
 * Données fictives du hub Paramètres, construites depuis l'état démo
 * partagé : profil, localisation et année modifiés par un rôle sont
 * visibles par les autres rôles. Licence/sync/sauvegarde fictives.
 */
export function buildDemoSettingsHubData(state: DemoState): SettingsHubData {
  const yearRow = (row: Row) => ({
    id: row.id,
    label: String(row.label ?? ""),
    starts_on: typeof row.start_date === "string" ? row.start_date : null,
    ends_on: typeof row.end_date === "string" ? row.end_date : null,
  });
  const current = state.academicYears.find((row) => row.is_current === true) ?? null;
  const expiresAt = `${shiftDate(state.today, 214)}T23:59:59.000Z`;
  return {
    school: {
      id: "demo1-school",
      slug: DEMO_SLUG,
      ...state.schoolProfile,
    },
    localization: {
      school_id: "demo1-school",
      school_name: state.schoolProfile.name,
      slug: DEMO_SLUG,
      ...state.localization,
    },
    academic: {
      currentYear: current ? yearRow(current) : null,
      years: state.academicYears.map(yearRow),
      periods: (state.collections["academic-periods"] ?? []).map((row) => ({
        id: row.id,
        label: String(row.label ?? ""),
        starts_on: typeof row.start_date === "string" ? row.start_date : null,
        ends_on: typeof row.end_date === "string" ? row.end_date : null,
        is_active: row.is_active === true,
      })),
    },
    status: {
      licence: {
        state: "active",
        daysRemaining: 214,
        expiresAt,
        graceDays: 30,
        planName: "Pro (démo)",
      },
      sync: { state: "ok", lastSyncAt: `${state.today}T07:12:00.000Z` },
      backup: { state: "ok", lastBackupAt: `${state.today}T06:00:00.000Z` },
    },
    audit: state.activity.slice(0, 10).map((row) => ({
      id: row.id,
      action: String(row.action ?? "UPDATE"),
      created_at: String(row.created_at ?? `${state.today}T12:00:00.000Z`),
      actor_role: typeof row.actor_role === "string" ? row.actor_role : null,
      actor_email:
        typeof row.actor_role === "string" && row.actor_role in DEMO_ACTORS
          ? DEMO_ACTORS[row.actor_role as DemoActor].email
          : undefined,
      entity_table: typeof row.entity_table === "string" ? row.entity_table : null,
    })),
  };
}
