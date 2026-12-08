export type DirectorDashboardCourse = {
  id: string;
  nom: string;
  classe_id: string;
  salle: string | null;
  heure_debut: string;
  heure_fin: string;
};

export type DirectorDashboardClass = {
  id: string;
  nom: string;
};

export type DirectorDashboardStudent = {
  id: string;
  classe_id: string | null;
};

export type DirectorDashboardAttendance = {
  student_id: string;
  course_id: string;
  statut: string;
  source: string;
};

export type DirectorDashboardRow = {
  course: string;
  className: string;
  room: string;
  start: string;
  end: string;
  expected: number;
  present: number;
  absent: number;
};

export type DirectorDashboardSummary = {
  activeStudents: number;
  presentStudents: number;
  qrScans: number;
  plannedCourses: number;
  rows: DirectorDashboardRow[];
};

/**
 * Build a privacy-minimised dashboard summary from rows already scoped to one
 * school and one Conakry school day by the server page.
 *
 * No student names, student IDs, QR tokens, payment records or ledger data are
 * returned from this function.
 */
export function buildDirectorDashboardSummary(input: {
  students: DirectorDashboardStudent[];
  courses: DirectorDashboardCourse[];
  classes: DirectorDashboardClass[];
  attendance: DirectorDashboardAttendance[];
}): DirectorDashboardSummary {
  const classNames = new Map(input.classes.map((item) => [item.id, item.nom]));
  const classCounts = new Map<string, number>();
  const studentClassById = new Map(input.students.map((student) => [student.id, student.classe_id]));
  const validCourses = input.courses.filter((course) => classNames.has(course.classe_id));
  const courseById = new Map(validCourses.map((course) => [course.id, course]));

  for (const student of input.students) {
    if (student.classe_id) {
      classCounts.set(student.classe_id, (classCounts.get(student.classe_id) ?? 0) + 1);
    }
  }

  const presentStudents = new Set<string>();
  const scannedStudentCourses = new Set<string>();

  const attendanceByCourse = new Map<string, {
    present: Set<string>;
    absent: Set<string>;
  }>();

  for (const event of input.attendance) {
    const course = courseById.get(event.course_id);
    if (!course || studentClassById.get(event.student_id) !== course.classe_id) continue;

    let courseAttendance = attendanceByCourse.get(event.course_id);
    if (!courseAttendance) {
      courseAttendance = { present: new Set<string>(), absent: new Set<string>() };
      attendanceByCourse.set(event.course_id, courseAttendance);
    }

    if (event.statut === "absent") {
      courseAttendance.absent.add(event.student_id);
    } else {
      courseAttendance.present.add(event.student_id);
      presentStudents.add(event.student_id);
    }

    if (event.source === "scan") scannedStudentCourses.add(`${event.course_id}:${event.student_id}`);
  }

  const rows = [...validCourses]
    .sort((a, b) => a.heure_debut.localeCompare(b.heure_debut) || a.nom.localeCompare(b.nom))
    .map((course) => {
      const attendance = attendanceByCourse.get(course.id);
      return {
        course: course.nom,
        className: classNames.get(course.classe_id) ?? "Classe non renseignée",
        room: course.salle?.trim() || "Non renseignée",
        start: course.heure_debut,
        end: course.heure_fin,
        expected: classCounts.get(course.classe_id) ?? 0,
        present: attendance?.present.size ?? 0,
        absent: attendance?.absent.size ?? 0,
      };
    });

  return {
    activeStudents: input.students.length,
    presentStudents: presentStudents.size,
    qrScans: scannedStudentCourses.size,
    plannedCourses: rows.length,
    rows,
  };
}
