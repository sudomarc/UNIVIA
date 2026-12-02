export type TeacherPayrollInput = {
  id: string;
  nom: string;
  prenom: string | null;
  rate_per_2_hours_gnf: number;
};

export type TeacherActivityInput = {
  teacher_id: string;
  activity_date: string;
  hours: number | string;
  validated: boolean;
  attendance_status?: "present" | "absent" | "cancelled";
};

export type TeacherPayrollRow = {
  teacher_id: string;
  teacher_name: string;
  total_hours: number;
  rate_per_2_hours_gnf: number;
  salary_gnf: number;
};

export function isPayrollMonth(value: string): boolean {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return false;
  const date = new Date(`${value}-01T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 7) === value;
}

export function calculateTeacherPayroll(
  teachers: TeacherPayrollInput[],
  activities: TeacherActivityInput[],
  month: string
): TeacherPayrollRow[] {
  if (!isPayrollMonth(month)) return [];
  const start = `${month}-01`;
  const end = new Date(`${start}T00:00:00.000Z`);
  end.setUTCMonth(end.getUTCMonth() + 1);
  const endDate = end.toISOString().slice(0, 10);
  const hundredthsByTeacher = new Map<string, number>();

  for (const activity of activities) {
    if (!activity.validated || activity.attendance_status === "absent" ||
        activity.attendance_status === "cancelled" || activity.activity_date < start ||
        activity.activity_date >= endDate) continue;
    const hours = Number(activity.hours);
    if (!Number.isFinite(hours) || hours <= 0) continue;
    const hundredths = Math.round(hours * 100);
    hundredthsByTeacher.set(
      activity.teacher_id,
      (hundredthsByTeacher.get(activity.teacher_id) ?? 0) + hundredths
    );
  }

  return teachers.map((teacher) => {
    const totalHoursHundredths = hundredthsByTeacher.get(teacher.id) ?? 0;
    return {
      teacher_id: teacher.id,
      teacher_name: [teacher.prenom, teacher.nom].filter(Boolean).join(" "),
      total_hours: totalHoursHundredths / 100,
      rate_per_2_hours_gnf: teacher.rate_per_2_hours_gnf,
      salary_gnf: Math.round((totalHoursHundredths * teacher.rate_per_2_hours_gnf) / 200),
    };
  });
}
