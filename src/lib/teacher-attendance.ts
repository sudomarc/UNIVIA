import { isPayrollMonth } from "./teacher-payroll.ts";

export type TeacherCourseSchedule = {
  id: string;
  classe_id: string;
  class_name: string;
  jour_semaine: number;
  attendance_tracking_from: string;
};

export type TeacherCourseSession = {
  course_id: string;
  activity_date: string;
  attendance_status: "present" | "absent" | "cancelled";
  validated: boolean;
};

export type TeacherClassAttendanceRow = {
  classe_id: string;
  class_name: string;
  honored_sessions: number;
  planned_sessions: number;
  cancelled_sessions: number;
  attendance_rate_percent: number | null;
};

export function calculateTeacherClassAttendance(
  courses: TeacherCourseSchedule[],
  sessions: TeacherCourseSession[],
  month: string,
  today: string
): TeacherClassAttendanceRow[] {
  if (!isPayrollMonth(month)) return [];

  const sessionByCourseAndDate = new Map(
    sessions.map((session) => [`${session.course_id}:${session.activity_date}`, session])
  );
  const attendanceByClass = new Map<string, TeacherClassAttendanceRow>();
  const start = new Date(`${month}-01T00:00:00.000Z`);
  const year = start.getUTCFullYear();
  const monthIndex = start.getUTCMonth();
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();

  for (const course of courses) {
    if (!Number.isInteger(course.jour_semaine) || course.jour_semaine < 0 || course.jour_semaine > 6) continue;

    let row = attendanceByClass.get(course.classe_id);
    if (!row) {
      row = {
        classe_id: course.classe_id,
        class_name: course.class_name,
        honored_sessions: 0,
        planned_sessions: 0,
        cancelled_sessions: 0,
        attendance_rate_percent: null,
      };
      attendanceByClass.set(course.classe_id, row);
    }

    for (let day = 1; day <= daysInMonth; day += 1) {
      const date = new Date(Date.UTC(year, monthIndex, day));
      const activityDate = date.toISOString().slice(0, 10);
      if (activityDate < course.attendance_tracking_from ||
          activityDate >= today || date.getUTCDay() !== course.jour_semaine) continue;

      const session = sessionByCourseAndDate.get(`${course.id}:${activityDate}`);
      if (session?.attendance_status === "cancelled" && session.validated) {
        row.cancelled_sessions += 1;
        continue;
      }

      row.planned_sessions += 1;
      if (session?.attendance_status === "present" && session.validated) {
        row.honored_sessions += 1;
      }
    }
  }

  return [...attendanceByClass.values()]
    .map((row) => ({
      ...row,
      attendance_rate_percent: row.planned_sessions
        ? Math.round((row.honored_sessions / row.planned_sessions) * 10_000) / 100
        : null,
    }))
    .sort((left, right) => left.class_name.localeCompare(right.class_name, "fr"));
}
