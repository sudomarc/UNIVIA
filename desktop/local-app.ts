import type { DatabaseSync } from "node:sqlite";
import type { LocalActor, LocalRole } from "./local-auth.ts";
import { enqueueWithin, type LocalEventStore } from "./local-store.ts";

export type LicenseWriteState = "active" | "grace" | "read_only" | "revoked" | "none";

/** Matrice de permissions locale : la licence ne donne aucune permission. */
export const LOCAL_PERMISSIONS: Record<string, readonly LocalRole[]> = {
  "students.read": ["direction", "scolarite", "comptabilite", "enseignant", "agent", "admissions"],
  "students.create": ["direction", "scolarite"],
  "applications.submit": ["admissions", "direction"],
  "applications.decide": ["direction"],
  "applications.validate": ["scolarite"],
  "payments.record": ["comptabilite"],
  "attendance.mark": ["agent", "scolarite"],
  "grades.enter": ["enseignant"],
  "grades.publish": ["scolarite", "direction"],
  "work.read": ["direction", "scolarite", "comptabilite", "enseignant", "agent", "admissions"],
  "sync.run": ["direction"],
  "backup.run": ["direction"],
  "status.read": ["direction", "scolarite"],
};

function cleanText(value: unknown, max = 200): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.length > max) throw new Error("input_invalid");
  return text;
}

function cleanAmount(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0 || value > 1_000_000_000) {
    throw new Error("amount_invalid");
  }
  return value;
}

/**
 * Métier local intégré du prototype prouvé (6 rôles, files inter-rôles),
 * branché sur l'outbox du repo : chaque écriture métier, sa tâche pour le
 * rôle suivant et son événement de sync sont dans UNE transaction SQLite.
 * Aucune donnée de démonstration n'est seedée ici.
 */
export class LocalApp {
  private readonly store: LocalEventStore;
  private readonly licenseState: () => LicenseWriteState;
  constructor(
    store: LocalEventStore,
    licenseState: () => LicenseWriteState = () => "active"
  ) {
    this.store = store;
    this.licenseState = licenseState;
    this.store.withDatabase((database) => {
      database.exec(`
        CREATE TABLE IF NOT EXISTS local_students (
          id TEXT PRIMARY KEY, school_id TEXT NOT NULL, name TEXT NOT NULL,
          class_name TEXT NOT NULL, fees_due INTEGER NOT NULL DEFAULT 0,
          fees_paid INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS local_applications (
          id TEXT PRIMARY KEY, school_id TEXT NOT NULL, name TEXT NOT NULL,
          class_name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
          decision_reason TEXT, created_at TEXT NOT NULL, decided_by TEXT
        );
        CREATE TABLE IF NOT EXISTS local_payments (
          id TEXT PRIMARY KEY, school_id TEXT NOT NULL, student_id TEXT NOT NULL,
          amount INTEGER NOT NULL, method TEXT NOT NULL, received_by TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS local_attendance (
          id TEXT PRIMARY KEY, school_id TEXT NOT NULL, student_id TEXT NOT NULL,
          present INTEGER NOT NULL, by_role TEXT NOT NULL, created_at TEXT NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS local_attendance_day_idx
          ON local_attendance (school_id, student_id, substr(created_at, 1, 10));
        CREATE TABLE IF NOT EXISTS local_grades (
          id TEXT PRIMARY KEY, school_id TEXT NOT NULL, student_id TEXT NOT NULL,
          subject TEXT NOT NULL, score REAL NOT NULL,
          status TEXT NOT NULL DEFAULT 'saisie', created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS local_work_items (
          id TEXT PRIMARY KEY, school_id TEXT NOT NULL, for_role TEXT NOT NULL,
          kind TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL
        );
      `);
    });
  }

  private assertActor(actor: LocalActor, permission: string) {
    if (!actor || actor.schoolId !== this.store.schoolId) throw new Error("school_mismatch");
    const allowed = LOCAL_PERMISSIONS[permission] ?? [];
    if (!allowed.includes(actor.role)) throw new Error("forbidden");
  }

  private assertWritable() {
    const state = this.licenseState();
    if (state === "read_only" || state === "revoked" || state === "none") {
      // Lecture/export/sync toujours permis ; seule l'écriture s'arrête.
      throw new Error("license_read_only");
    }
  }

  private emit(database: DatabaseSync, type: string, payload: Record<string, unknown>) {
    enqueueWithin(database, this.store.schoolId, {
      eventId: crypto.randomUUID(),
      schoolId: this.store.schoolId,
      type,
      payload,
      createdAt: new Date().toISOString(),
    });
  }

  private addWork(
    database: DatabaseSync,
    forRole: LocalRole,
    kind: string,
    title: string,
    detail: string
  ) {
    database
      .prepare(
        `INSERT INTO local_work_items (id, school_id, for_role, kind, title, detail, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(crypto.randomUUID(), this.store.schoolId, forRole, kind, title, detail, new Date().toISOString());
  }

  listStudents(actor: LocalActor) {
    this.assertActor(actor, "students.read");
    return this.store.withDatabase((database) =>
      database
        .prepare(
          `SELECT id, name, class_name AS className, fees_due AS feesDue, fees_paid AS feesPaid,
                  fees_due - fees_paid AS balanceDue
           FROM local_students WHERE school_id = ? ORDER BY name`
        )
        .all(this.store.schoolId)
    );
  }

  createStudent(actor: LocalActor, input: { name: string; className: string; feesDue?: number }) {
    this.assertActor(actor, "students.create");
    this.assertWritable();
    const name = cleanText(input.name);
    const className = cleanText(input.className);
    const feesDue = input.feesDue === undefined ? 0 : cleanAmount(input.feesDue);
    const id = `ETU-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    return this.store.transaction((database) => {
      database
        .prepare(
          `INSERT INTO local_students (id, school_id, name, class_name, fees_due, fees_paid, created_at)
           VALUES (?, ?, ?, ?, ?, 0, ?)`
        )
        .run(id, this.store.schoolId, name, className, feesDue, new Date().toISOString());
      this.addWork(database, "comptabilite", "facturation", "Nouvel étudiant à facturer", `${name} (${className})`);
      this.emit(database, "student.enrolled", { studentId: id, name, className, feesDue });
      return { studentId: id };
    });
  }

  submitApplication(actor: LocalActor, input: { name: string; className: string }) {
    this.assertActor(actor, "applications.submit");
    this.assertWritable();
    const name = cleanText(input.name);
    const className = cleanText(input.className);
    const id = crypto.randomUUID();
    return this.store.transaction((database) => {
      database
        .prepare(
          `INSERT INTO local_applications (id, school_id, name, class_name, created_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(id, this.store.schoolId, name, className, new Date().toISOString());
      this.addWork(database, "direction", "admission", "Décision d'admission", `${name} — ${className}`);
      this.emit(database, "application.submitted", { applicationId: id, name, className });
      return { applicationId: id };
    });
  }

  decideApplication(
    actor: LocalActor,
    input: { applicationId: string; approve: boolean; reason?: string }
  ) {
    this.assertActor(actor, "applications.decide");
    this.assertWritable();
    if (!input.approve && cleanText(input.reason ?? "", 500).length < 3) {
      throw new Error("reason_required");
    }
    return this.store.transaction((database) => {
      const app = database
        .prepare("SELECT * FROM local_applications WHERE id = ? AND school_id = ?")
        .get(input.applicationId, this.store.schoolId) as
        | { name: string; class_name: string; status: string }
        | undefined;
      if (!app || app.status !== "pending") throw new Error("application_not_pending");
      database
        .prepare(
          "UPDATE local_applications SET status = ?, decided_by = ?, decision_reason = ? WHERE id = ?"
        )
        .run(input.approve ? "approved" : "refused", actor.role, input.approve ? null : input.reason!.trim(), input.applicationId);
      this.addWork(
        database,
        input.approve ? "scolarite" : "admissions",
        "admission",
        input.approve ? "Admission approuvée" : "Admission refusée",
        `${app.name} — ${app.class_name}`
      );
      this.emit(database, input.approve ? "application.approved" : "application.refused", {
        applicationId: input.applicationId,
      });
      return { approved: input.approve };
    });
  }

  validateApplication(actor: LocalActor, input: { applicationId: string; feesDue?: number }) {
    this.assertActor(actor, "applications.validate");
    this.assertWritable();
    const feesDue = input.feesDue === undefined ? 0 : cleanAmount(input.feesDue);
    return this.store.transaction((database) => {
      const app = database
        .prepare("SELECT * FROM local_applications WHERE id = ? AND school_id = ?")
        .get(input.applicationId, this.store.schoolId) as
        | { name: string; class_name: string; status: string }
        | undefined;
      if (!app || app.status !== "approved") throw new Error("application_not_approved");
      const studentId = `ETU-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      database
        .prepare("UPDATE local_applications SET status = 'validated', decided_by = ? WHERE id = ?")
        .run(actor.role, input.applicationId);
      database
        .prepare(
          `INSERT INTO local_students (id, school_id, name, class_name, fees_due, fees_paid, created_at)
           VALUES (?, ?, ?, ?, ?, 0, ?)`
        )
        .run(studentId, this.store.schoolId, app.name, app.class_name, feesDue, new Date().toISOString());
      this.addWork(database, "comptabilite", "facturation", "Nouvel étudiant à facturer", `${app.name} (${app.class_name})`);
      this.emit(database, "student.enrolled", { studentId, name: app.name, className: app.class_name, feesDue });
      return { studentId };
    });
  }

  recordPayment(
    actor: LocalActor,
    input: { studentId: string; amount: number; method?: string }
  ) {
    this.assertActor(actor, "payments.record");
    this.assertWritable();
    const amount = cleanAmount(input.amount);
    const method = cleanText(input.method ?? "Espèces", 50);
    const paymentId = crypto.randomUUID();
    return this.store.transaction((database) => {
      const student = database
        .prepare("SELECT * FROM local_students WHERE id = ? AND school_id = ?")
        .get(input.studentId, this.store.schoolId) as
        | { name: string; fees_due: number; fees_paid: number }
        | undefined;
      if (!student) throw new Error("student_not_found");
      database
        .prepare(
          `INSERT INTO local_payments (id, school_id, student_id, amount, method, received_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(paymentId, this.store.schoolId, input.studentId, amount, method, actor.role, new Date().toISOString());
      database
        .prepare("UPDATE local_students SET fees_paid = fees_paid + ? WHERE id = ?")
        .run(amount, input.studentId);
      const balanceDue = student.fees_due - (student.fees_paid + amount);
      this.addWork(
        database,
        "direction",
        "encaissement",
        "Encaissement enregistré",
        `${student.name} : ${amount} GNF (${method}). Reste dû : ${balanceDue} GNF`
      );
      this.emit(database, "payment.recorded", {
        paymentId,
        studentId: input.studentId,
        amount,
        method,
        balanceDue,
      });
      return { paymentId, balanceDue };
    });
  }

  markAttendance(actor: LocalActor, input: { qrPayload: string; present?: boolean }) {
    this.assertActor(actor, "attendance.mark");
    this.assertWritable();
    const studentId = cleanText(String(input.qrPayload ?? "").replace(/^UNIVIA:/i, ""), 100);
    const present = input.present !== false;
    return this.store.transaction((database) => {
      const student = database
        .prepare("SELECT name, class_name FROM local_students WHERE id = ? AND school_id = ?")
        .get(studentId, this.store.schoolId) as { name: string; class_name: string } | undefined;
      if (!student) throw new Error("student_not_found");
      const today = new Date().toISOString().slice(0, 10);
      const existing = database
        .prepare(
          `SELECT present FROM local_attendance
           WHERE school_id = ? AND student_id = ? AND substr(created_at, 1, 10) = ?`
        )
        .get(this.store.schoolId, studentId, today) as { present: number } | undefined;
      if (existing) {
        return { studentName: student.name, present: Boolean(existing.present), deduplicated: true };
      }
      const id = crypto.randomUUID();
      database
        .prepare(
          `INSERT INTO local_attendance (id, school_id, student_id, present, by_role, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(id, this.store.schoolId, studentId, present ? 1 : 0, actor.role, new Date().toISOString());
      if (!present) {
        this.addWork(database, "scolarite", "absence", "Absence signalée", `${student.name} (${student.class_name})`);
        this.addWork(database, "direction", "absence", "Absence signalée", `${student.name} (${student.class_name})`);
      }
      this.emit(database, "attendance.marked", { attendanceId: id, studentId, present });
      return { studentName: student.name, present, deduplicated: false };
    });
  }

  enterGrade(actor: LocalActor, input: { studentId: string; subject: string; score: number }) {
    this.assertActor(actor, "grades.enter");
    this.assertWritable();
    const subject = cleanText(input.subject, 100);
    if (typeof input.score !== "number" || !(input.score >= 0 && input.score <= 20)) {
      throw new Error("score_invalid");
    }
    const gradeId = crypto.randomUUID();
    return this.store.transaction((database) => {
      const student = database
        .prepare("SELECT name FROM local_students WHERE id = ? AND school_id = ?")
        .get(input.studentId, this.store.schoolId) as { name: string } | undefined;
      if (!student) throw new Error("student_not_found");
      database
        .prepare(
          `INSERT INTO local_grades (id, school_id, student_id, subject, score, status, created_at)
           VALUES (?, ?, ?, ?, ?, 'saisie', ?)`
        )
        .run(gradeId, this.store.schoolId, input.studentId, subject, input.score, new Date().toISOString());
      this.addWork(database, "scolarite", "note", "Note saisie", `${student.name} — ${subject} : ${input.score}/20`);
      this.emit(database, "grade.recorded", { gradeId, studentId: input.studentId, subject, score: input.score });
      return { gradeId };
    });
  }

  publishGrades(actor: LocalActor) {
    this.assertActor(actor, "grades.publish");
    this.assertWritable();
    return this.store.transaction((database) => {
      const result = database
        .prepare("UPDATE local_grades SET status = 'published' WHERE school_id = ? AND status = 'saisie'")
        .run(this.store.schoolId);
      const published = Number(result.changes);
      if (published > 0) {
        this.addWork(database, "direction", "notes", "Notes publiées", `${published} note(s) publiée(s)`);
        this.emit(database, "grades.published", { count: published });
      }
      return { published };
    });
  }

  workQueue(actor: LocalActor, role?: LocalRole) {
    this.assertActor(actor, "work.read");
    const target = role ?? actor.role;
    if (target !== actor.role && actor.role !== "direction") throw new Error("forbidden");
    return this.store.withDatabase((database) =>
      database
        .prepare(
          `SELECT id, for_role AS forRole, kind, title, detail, status, created_at AS createdAt
           FROM local_work_items
           WHERE school_id = ? AND for_role = ? AND status = 'open'
           ORDER BY created_at DESC`
        )
        .all(this.store.schoolId, target)
    );
  }

  completeWork(actor: LocalActor, workId: string) {
    this.assertActor(actor, "work.read");
    this.assertWritable();
    return this.store.transaction((database) => {
      const result = database
        .prepare(
          `UPDATE local_work_items SET status = 'done'
           WHERE id = ? AND school_id = ? AND for_role = ? AND status = 'open'`
        )
        .run(workId, this.store.schoolId, actor.role);
      if (Number(result.changes) === 0) throw new Error("work_not_found");
      return { done: true };
    });
  }

  /** Projection lecture seule envoyée au cloud (familles) : notes publiées seules. */
  publicProjection() {
    return this.store.withDatabase((database) => {
      const students = database
        .prepare(
          `SELECT id, name, class_name, fees_due, fees_paid FROM local_students
           WHERE school_id = ? ORDER BY name`
        )
        .all(this.store.schoolId) as Array<{
        id: string;
        name: string;
        class_name: string;
        fees_due: number;
        fees_paid: number;
      }>;
      return students.map((student) => ({
        studentId: student.id,
        name: student.name,
        className: student.class_name,
        feesDue: student.fees_due,
        feesPaid: student.fees_paid,
        balanceDue: student.fees_due - student.fees_paid,
        grades: database
          .prepare(
            `SELECT subject, score FROM local_grades
             WHERE school_id = ? AND student_id = ? AND status = 'published'`
          )
          .all(this.store.schoolId, student.id),
      }));
    });
  }
}
