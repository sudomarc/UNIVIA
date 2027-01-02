"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent, type CSSProperties } from "react";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { EmptyState } from "@/components/ui/EmptyState";
import { ActionMenu } from "@/components/ui/ActionMenu";

type Faculty = { id: string; name: string; code: string; description: string | null; is_active: boolean };
type Department = { id: string; faculty_id: string; name: string; code: string; head_teacher_id: string | null; is_active: boolean };
type LmdLevel = { id: string; name: "Licence" | "Master" | "Doctorat"; code: "L" | "M" | "D"; cycle_order: number; standard_duration_years: number };
type Program = {
  id: string; department_id: string; lmd_level_id: string | null; name: string; code: string;
  degree_type: string; accreditor: string | null; structure_model: string;
  standard_duration_semesters: number | null; duration_periods: number | null;
  total_credits: number | null; credits_required: number | null; is_active: boolean;
};
type AcademicCycle = { id: string; code: string; name: string; structure_model: string | null; sort_order: number; is_active: boolean };
type AcademicLevel = {
  id: string; cycle_id: string | null; program_id: string | null; code: string; name: string;
  sort_order: number; duration_periods: number | null; credits_required: number | null; is_active: boolean;
};
type AcademicPeriod = {
  id: string; academic_year_id: string; program_id: string | null; level_id: string | null;
  code: string; label: string; period_type: string; sequence: number;
  start_date: string; end_date: string; is_active: boolean;
};
type StudentGroup = {
  id: string; academic_year_id: string; program_id: string; level_id: string | null;
  curriculum_version_id: string | null; code: string; name: string; capacity: number | null; is_active: boolean;
};
type TeachingAssignment = {
  id: string; academic_year_id: string; teacher_id: string; ue_id: string | null; ec_id: string | null;
  academic_period_id: string | null; hours_cm: number; hours_td: number; hours_tp: number;
  assignment_role: string; is_active: boolean;
};
type Teacher = { id: string; nom: string; prenom: string | null };
type AcademicYear = { id: string; label: string; start_date: string; end_date: string; is_current: boolean };
type Semester = {
  id: string; academic_year_id: string; number: number; label: string;
  start_date: string; end_date: string; exam_start_date: string | null; exam_end_date: string | null;
};
type CurriculumVersion = {
  id: string; program_id: string; version: string; academic_year_id: string;
  effective_from: string; effective_to: string | null; total_credits: number; is_published: boolean;
};
type UE = {
  id: string; curriculum_version_id: string; semester_id: string; code: string; name: string;
  credits: number; is_mandatory: boolean; department_id: string | null;
  coordinator_teacher_id: string | null; description: string | null;
};
type AcademicRules = {
  id: string; school_id: string; program_id: string | null; curriculum_version_id: string | null; academic_year_id: string; is_active: boolean;
  allow_credit_compensation: boolean | null; compensation_threshold: number | null; max_compensated_credits: number | null;
  allow_makeup_exams: boolean | null; makeup_grade_cap: number | null; allow_repeat_year: boolean | null; max_repeat_count: number | null;
  min_credits_to_progress: number | null; require_all_mandatory_ue: boolean | null;
  ue_validation_threshold: number | null; ec_validation_threshold: number | null;
  enrollment_deadline_days: number | null; grade_submission_deadline_days: number | null;
};

type Tab = "structure" | "cycles" | "calendar" | "periods" | "curriculum" | "groups" | "teaching" | "rules";

const STRUCTURE_MODELS = [
  { id: "lmd", label: "LMD" },
  { id: "bts", label: "BTS" },
  { id: "engineering", label: "Formation d'ingénieur" },
  { id: "university_diploma", label: "Diplôme universitaire" },
  { id: "certificate", label: "Certificat" },
  { id: "custom", label: "Structure personnalisée" },
];
const PERIOD_TYPES = [
  { id: "semester", label: "Semestre" },
  { id: "trimester", label: "Trimestre" },
  { id: "term", label: "Terme" },
  { id: "year", label: "Année" },
  { id: "custom", label: "Période libre" },
];
async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = (body as { error?: string }).error ?? "erreur";
    const labels: Record<string, string> = {
      permission_academique_requise: "Votre rôle ne permet pas cette opération.",
      champs_invalides: "Vérifiez les champs obligatoires et leurs formats.",
      trop_de_requetes: "Trop de demandes. Réessayez dans une minute.",
      erreur_base: "Les données académiques sont indisponibles.",
      faculte_deja_existante: "Cette faculté existe déjà.",
      departement_deja_existant: "Ce département existe déjà.",
      programme_deja_existant: "Ce programme existe déjà.",
      niveau_lmd_deja_existant: "Ce niveau LMD existe déjà.",
      annee_deja_existante: "Cette année académique existe déjà.",
      semestre_deja_existant: "Ce semestre existe déjà.",
      version_deja_existante: "Cette version de maquette existe déjà.",
      ue_deja_existante: "Cette UE existe déjà.",
      regles_deja_existantes: "Les règles académiques existent déjà pour ce programme, cette version et cette année.",
      configuration_academique_incomplete: "Renseignez explicitement chaque paramètre académique ; aucune valeur institutionnelle n’est présélectionnée.",
      programme_version_ou_annee_introuvable: "Le programme, sa version et l’année doivent appartenir à cet établissement.",
      maquette_ou_semestre_introuvable: "La maquette et le semestre doivent appartenir à la structure sélectionnée.",
    };
    throw new Error(labels[code] ?? "Une erreur est survenue. Réessayez.");
  }
  return body as T;
}

function dateLabel(value: string): string {
  const date = new Date(value + "T12:00:00");
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(date);
}

export default function AcademicStructureWorkspace({ slug }: { slug: string }) {
  const base = `/api/schools/${encodeURIComponent(slug)}`;
  const [tab, setTab] = useState<Tab>("structure");
  const [openForm, setOpenForm] = useState<string | null>(null);
  const [faculties, setFaculties] = useState<Faculty[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [levels, setLevels] = useState<LmdLevel[]>([]);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [versions, setVersions] = useState<CurriculumVersion[]>([]);
  const [ues, setUes] = useState<UE[]>([]);
  const [rules, setRules] = useState<AcademicRules[]>([]);
  const [cycles, setCycles] = useState<AcademicCycle[]>([]);
  const [academicLevels, setAcademicLevels] = useState<AcademicLevel[]>([]);
  const [periods, setPeriods] = useState<AcademicPeriod[]>([]);
  const [groups, setGroups] = useState<StudentGroup[]>([]);
  const [assignments, setAssignments] = useState<TeachingAssignment[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);

  const [facultyId, setFacultyId] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [levelId, setLevelId] = useState("");
  const [programId, setProgramId] = useState("");
  const [yearId, setYearId] = useState("");
  const [versionId, setVersionId] = useState("");
  const [semesterId, setSemesterId] = useState("");

  const [facultyName, setFacultyName] = useState("");
  const [facultyCode, setFacultyCode] = useState("");
  const [facultyDescription, setFacultyDescription] = useState("");
  const [departmentName, setDepartmentName] = useState("");
  const [departmentCode, setDepartmentCode] = useState("");
  const [lmdLevelName, setLmdLevelName] = useState<"Licence" | "Master" | "Doctorat">("Licence");
  const [levelYears, setLevelYears] = useState("3");
  const [programName, setProgramName] = useState("");
  const [programCode, setProgramCode] = useState("");
  const [degreeType, setDegreeType] = useState("Licence");
  const [structureModel, setStructureModel] = useState("lmd");
  const [programDuration, setProgramDuration] = useState("6");
  const [programCredits, setProgramCredits] = useState("180");
  const [accreditor, setAccreditor] = useState("");

  const [cycleName, setCycleName] = useState("");
  const [cycleCode, setCycleCode] = useState("");
  const [levelCycleId, setLevelCycleId] = useState("");
  const [levelProgramId, setLevelProgramId] = useState("");
  const [levelName, setLevelName] = useState<string>("");
  const [levelCode, setLevelCode] = useState("");
  const [levelOrder, setLevelOrder] = useState("0");

  const [periodProgramId, setPeriodProgramId] = useState("");
  const [periodType, setPeriodType] = useState("semester");
  const [periodCode, setPeriodCode] = useState("");
  const [periodLabel, setPeriodLabel] = useState("");
  const [periodSequence, setPeriodSequence] = useState("1");
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");

  const [groupProgramId, setGroupProgramId] = useState("");
  const [groupLevelId, setGroupLevelId] = useState("");
  const [groupVersionId, setGroupVersionId] = useState("");
  const [groupCode, setGroupCode] = useState("");
  const [groupName, setGroupName] = useState("");
  const [groupCapacity, setGroupCapacity] = useState("");

  const [assignmentTeacherId, setAssignmentTeacherId] = useState("");
  const [assignmentUeId, setAssignmentUeId] = useState("");
  const [assignmentPeriodId, setAssignmentPeriodId] = useState("");
  const [assignmentRole, setAssignmentRole] = useState("responsible");
  const [assignmentHoursCm, setAssignmentHoursCm] = useState("0");
  const [assignmentHoursTd, setAssignmentHoursTd] = useState("0");
  const [assignmentHoursTp, setAssignmentHoursTp] = useState("0");

  const [yearLabel, setYearLabel] = useState("2026-2027");
  const [yearStart, setYearStart] = useState("2026-10-01");
  const [yearEnd, setYearEnd] = useState("2027-07-31");
  const [semesterNumber, setSemesterNumber] = useState("1");
  const [semesterLabel, setSemesterLabel] = useState("Semestre 1");
  const [semesterStart, setSemesterStart] = useState("2026-10-01");
  const [semesterEnd, setSemesterEnd] = useState("2027-02-28");
  const [examStart, setExamStart] = useState("");
  const [examEnd, setExamEnd] = useState("");

  const [versionLabel, setVersionLabel] = useState("V1");
  const [versionStart, setVersionStart] = useState("2026-10-01");
  const [versionEnd, setVersionEnd] = useState("");
  const [versionCredits, setVersionCredits] = useState("180");
  const [versionPublished, setVersionPublished] = useState(false);
  const [ueCode, setUeCode] = useState("");
  const [ueName, setUeName] = useState("");
  const [ueCredits, setUeCredits] = useState("6");
  const [ueMandatory, setUeMandatory] = useState(true);
  const [ueDescription, setUeDescription] = useState("");

  const [ruleValues, setRuleValues] = useState({
    allow_credit_compensation: null as boolean | null,
    compensation_threshold: "",
    max_compensated_credits: "",
    allow_makeup_exams: null as boolean | null,
    makeup_grade_cap: "",
    allow_repeat_year: null as boolean | null,
    max_repeat_count: "",
    min_credits_to_progress: "",
    require_all_mandatory_ue: null as boolean | null,
    ue_validation_threshold: "",
    ec_validation_threshold: "",
    enrollment_deadline_days: "",
    grade_submission_deadline_days: "",
  });

  const [loading, setLoading] = useState(true);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [loadingUes, setLoadingUes] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const get = useCallback(async <T,>(path: string, key: string): Promise<T[]> => {
    const result = await readJson<Record<string, T[]>>(
      await fetch(base + path, { credentials: "same-origin", cache: "no-store" })
    );
    return result[key] ?? [];
  }, [base]);

  const post = useCallback(async <T,>(path: string, payload: Record<string, unknown>, key: string): Promise<T> => {
    const result = await readJson<Record<string, T>>(
      await fetch(base + path, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
    );
    const value = result[key];
    if (!value) throw new Error("La réponse du serveur ne contient pas l'enregistrement attendu.");
    return value;
  }, [base]);

  const loadCore = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [facultyRows, departmentRows, levelRows, programRows, yearRows, cycleRows, academicLevelRows, teacherRows] = await Promise.all([
        get<Faculty>("/faculties", "faculties"),
        get<Department>("/departments", "departments"),
        get<LmdLevel>("/lmd-levels", "lmd_levels"),
        get<Program>("/programs", "programs"),
        get<AcademicYear>("/academic-years", "academic_years"),
        get<AcademicCycle>("/academic-cycles", "academic_cycles"),
        get<AcademicLevel>("/academic-levels", "academic_levels"),
        get<Teacher>("/teachers", "teachers").catch(() => []),
      ]);
      setFaculties(facultyRows);
      setDepartments(departmentRows);
      setLevels(levelRows);
      setPrograms(programRows);
      setYears(yearRows);
      setCycles(cycleRows);
      setAcademicLevels(academicLevelRows);
      setTeachers(teacherRows);
      setFacultyId((value) => value || facultyRows[0]?.id || "");
      setDepartmentId((value) => value || departmentRows[0]?.id || "");
      setLevelId((value) => value || levelRows[0]?.id || "");
      setProgramId((value) => value || programRows[0]?.id || "");
      const currentYear = yearRows.find((item) => item.is_current) ?? yearRows[0];
      setYearId((value) => value || currentYear?.id || "");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible de charger la structure académique.");
    } finally {
      setLoading(false);
    }
  }, [get]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadCore(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadCore]);

  useEffect(() => {
    if (!yearId) {
      const timer = window.setTimeout(() => {
        setSemesters([]);
        setRules([]);
        setPeriods([]);
        setGroups([]);
        setAssignments([]);
        setSemesterId("");
      }, 0);
      return () => window.clearTimeout(timer);
    }
    let cancelled = false;
    const loadYearData = async () => {
      try {
        const semesterRows = await get<Semester>(`/semesters?academic_year_id=${encodeURIComponent(yearId)}`, "semesters");
        const [periodRows, groupRows, assignmentRows] = await Promise.all([
          get<AcademicPeriod>(`/academic-periods?academic_year_id=${encodeURIComponent(yearId)}`, "academic_periods"),
          get<StudentGroup>(`/student-groups?academic_year_id=${encodeURIComponent(yearId)}`, "student_groups"),
          get<TeachingAssignment>(`/teaching-assignments?academic_year_id=${encodeURIComponent(yearId)}`, "teaching_assignments"),
        ]);
        if (!cancelled) {
          setPeriods(periodRows);
          setGroups(groupRows);
          setAssignments(assignmentRows);
        }
        const ruleRows = programId && versionId
          ? await get<AcademicRules>(`/academic-rules?academic_year_id=${encodeURIComponent(yearId)}&program_id=${encodeURIComponent(programId)}&curriculum_version_id=${encodeURIComponent(versionId)}`, "academic_rules")
          : [];
        if (!cancelled) {
          setSemesters(semesterRows);
          setRules(ruleRows);
          setSemesterId((value) => semesterRows.some((row) => row.id === value) ? value : semesterRows[0]?.id ?? "");
          if (ruleRows[0]) {
            const current = ruleRows[0];
            setRuleValues({
              allow_credit_compensation: current.allow_credit_compensation,
              compensation_threshold: String(current.compensation_threshold ?? ""),
              max_compensated_credits: String(current.max_compensated_credits ?? ""),
              allow_makeup_exams: current.allow_makeup_exams,
              makeup_grade_cap: String(current.makeup_grade_cap ?? ""),
              allow_repeat_year: current.allow_repeat_year,
              max_repeat_count: String(current.max_repeat_count ?? ""),
              min_credits_to_progress: String(current.min_credits_to_progress ?? ""),
              require_all_mandatory_ue: current.require_all_mandatory_ue,
              ue_validation_threshold: String(current.ue_validation_threshold ?? ""),
              ec_validation_threshold: String(current.ec_validation_threshold ?? ""),
              enrollment_deadline_days: String(current.enrollment_deadline_days ?? ""),
              grade_submission_deadline_days: String(current.grade_submission_deadline_days ?? ""),
            });
          } else {
            setRuleValues({
              allow_credit_compensation: null,
              compensation_threshold: "",
              max_compensated_credits: "",
              allow_makeup_exams: null,
              makeup_grade_cap: "",
              allow_repeat_year: null,
              max_repeat_count: "",
              min_credits_to_progress: "",
              require_all_mandatory_ue: null,
              ue_validation_threshold: "",
              ec_validation_threshold: "",
              enrollment_deadline_days: "",
              grade_submission_deadline_days: "",
            });
          }
        }
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "Impossible de charger l'année académique.");
      }
    };
    void loadYearData();
    return () => { cancelled = true; };
  }, [get, yearId, programId, versionId]);

  useEffect(() => {
    if (!programId) {
      const timer = window.setTimeout(() => {
        setVersions([]);
        setVersionId("");
      }, 0);
      return () => window.clearTimeout(timer);
    }
    let cancelled = false;
    const loadingTimer = window.setTimeout(() => setLoadingVersions(true), 0);
    void get<CurriculumVersion>(`/curriculum-versions?program_id=${encodeURIComponent(programId)}`, "curriculum_versions")
      .then((rows) => {
        if (!cancelled) {
          setVersions(rows);
          setVersionId((value) => rows.some((row) => row.id === value) ? value : rows[0]?.id ?? "");
        }
      })
      .catch((cause) => { if (!cancelled) setError(cause instanceof Error ? cause.message : "Versions indisponibles."); })
      .finally(() => { if (!cancelled) setLoadingVersions(false); });
    return () => {
      cancelled = true;
      window.clearTimeout(loadingTimer);
    };
  }, [get, programId]);

  useEffect(() => {
    if (!versionId) {
      const timer = window.setTimeout(() => setUes([]), 0);
      return () => window.clearTimeout(timer);
    }
    let cancelled = false;
    const loadingTimer = window.setTimeout(() => setLoadingUes(true), 0);
    void get<UE>(`/ues?curriculum_version_id=${encodeURIComponent(versionId)}`, "ues")
      .then((rows) => { if (!cancelled) setUes(rows); })
      .catch((cause) => { if (!cancelled) setError(cause instanceof Error ? cause.message : "UE indisponibles."); })
      .finally(() => { if (!cancelled) setLoadingUes(false); });
    return () => {
      cancelled = true;
      window.clearTimeout(loadingTimer);
    };
  }, [get, versionId]);

  const facultyOptions = useMemo(() => faculties.filter((item) => item.is_active), [faculties]);
  const departmentsForFaculty = useMemo(() => departments.filter((item) => item.faculty_id === facultyId), [departments, facultyId]);
  const departmentsForProgram = useMemo(() => departments.filter((item) => item.is_active), [departments]);
  const versionsForProgram = useMemo(() => versions.filter((item) => item.program_id === programId), [versions, programId]);
  const semestersForYear = useMemo(() => semesters.filter((item) => item.academic_year_id === yearId), [semesters, yearId]);
  const selectedProgram = programs.find((item) => item.id === programId);
  const selectedVersion = versions.find((item) => item.id === versionId);
  const existingRules = rules.find((item) => item.academic_year_id === yearId && item.program_id === programId && item.curriculum_version_id === versionId);

  async function runCreate<T>(
    key: string,
    operation: () => Promise<T>,
    onCreated: (value: T) => void,
    message: string
  ) {
    setBusy(key);
    setError("");
    setNotice("");
    try {
      const value = await operation();
      onCreated(value);
      setNotice(message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "L'enregistrement a échoué.");
    } finally {
      setBusy(null);
    }
  }

  async function createFaculty(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runCreate("faculty",
      () => post<Faculty>("/faculties", { name: facultyName, code: facultyCode.toUpperCase(), description: facultyDescription || null }, "faculty"),
      (value) => { setFaculties((rows) => [...rows, value].sort((a, b) => a.name.localeCompare(b.name, "fr"))); setFacultyId(value.id); setFacultyName(""); setFacultyCode(""); setFacultyDescription(""); },
      "Faculté créée."
    );
  }

  async function createDepartment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runCreate("department",
      () => post<Department>("/departments", { name: departmentName, code: departmentCode.toUpperCase(), faculty_id: facultyId }, "department"),
      (value) => { setDepartments((rows) => [...rows, value].sort((a, b) => a.name.localeCompare(b.name, "fr"))); setDepartmentId(value.id); setDepartmentName(""); setDepartmentCode(""); },
      "Département créé."
    );
  }

  async function createLevel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const config = {
      Licence: { code: "L", cycle_order: 1 },
      Master: { code: "M", cycle_order: 2 },
      Doctorat: { code: "D", cycle_order: 3 },
    }[lmdLevelName];
    await runCreate("level",
      () => post<LmdLevel>("/lmd-levels", { name: lmdLevelName, code: config.code, cycle_order: config.cycle_order, standard_duration_years: Number(levelYears) }, "lmd_level"),
      (value) => { setLevels((rows) => [...rows, value].sort((a, b) => a.cycle_order - b.cycle_order)); setLevelId(value.id); },
      "Niveau LMD créé."
    );
  }

  async function createProgram(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const usesLmdLevel = structureModel === "lmd";
    if (!departmentId || (usesLmdLevel && !levelId)) return;
    await runCreate("program",
      () => post<Program>("/programs", {
        name: programName, code: programCode.toUpperCase(), department_id: departmentId,
        lmd_level_id: usesLmdLevel ? levelId : null,
        degree_type: degreeType,
        structure_model: structureModel,
        standard_duration_semesters: usesLmdLevel && programDuration ? Number(programDuration) : null,
        duration_periods: programDuration ? Number(programDuration) : null,
        total_credits: programCredits ? Number(programCredits) : null,
        accreditor: accreditor || null,
      }, "program"),
      (value) => { setPrograms((rows) => [...rows, value].sort((a, b) => a.name.localeCompare(b.name, "fr"))); setProgramId(value.id); setProgramName(""); setProgramCode(""); setAccreditor(""); },
      "Programme créé."
    );
  }

  async function createCycle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runCreate("cycle",
      () => post<AcademicCycle>("/academic-cycles", {
        code: cycleCode.toUpperCase(), name: cycleName, structure_model: structureModel, sort_order: cycles.length,
      }, "academic_cycle"),
      (value) => { setCycles((rows) => [...rows, value].sort((a, b) => a.sort_order - b.sort_order)); setCycleCode(""); setCycleName(""); },
      "Cycle créé."
    );
  }

  async function createAcademicLevel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runCreate("academic-level",
      () => post<AcademicLevel>("/academic-levels", {
        cycle_id: levelCycleId || null,
        program_id: levelProgramId || null,
        code: levelCode.toUpperCase(), name: levelName, sort_order: Number(levelOrder),
      }, "academic_level"),
      (value) => { setAcademicLevels((rows) => [...rows, value].sort((a, b) => a.sort_order - b.sort_order)); setLevelCode(""); setLevelName(""); },
      "Niveau créé."
    );
  }

  async function createPeriod(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!yearId) return;
    await runCreate("period",
      () => post<AcademicPeriod>("/academic-periods", {
        academic_year_id: yearId,
        program_id: periodProgramId || null,
        code: periodCode.toUpperCase(), label: periodLabel,
        period_type: periodType, sequence: Number(periodSequence),
        start_date: periodStart, end_date: periodEnd,
      }, "academic_period"),
      (value) => { setPeriods((rows) => [...rows, value].sort((a, b) => a.sequence - b.sequence)); setPeriodCode(""); setPeriodLabel(""); },
      "Période académique créée."
    );
  }

  async function createGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!yearId) return;
    await runCreate("group",
      () => post<StudentGroup>("/student-groups", {
        academic_year_id: yearId,
        program_id: groupProgramId,
        level_id: groupLevelId || null,
        curriculum_version_id: groupVersionId || null,
        code: groupCode.toUpperCase(), name: groupName,
        capacity: groupCapacity ? Number(groupCapacity) : null,
      }, "student_group"),
      (value) => { setGroups((rows) => [...rows, value].sort((a, b) => a.name.localeCompare(b.name, "fr"))); setGroupCode(""); setGroupName(""); setGroupCapacity(""); },
      "Groupe créé."
    );
  }

  async function createAssignment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!yearId || !assignmentTeacherId || !assignmentUeId) return;
    await runCreate("assignment",
      () => post<TeachingAssignment>("/teaching-assignments", {
        academic_year_id: yearId,
        teacher_id: assignmentTeacherId,
        ue_id: assignmentUeId,
        academic_period_id: assignmentPeriodId || null,
        assignment_role: assignmentRole,
        hours_cm: Number(assignmentHoursCm),
        hours_td: Number(assignmentHoursTd),
        hours_tp: Number(assignmentHoursTp),
      }, "teaching_assignment"),
      (value) => { setAssignments((rows) => [value, ...rows]); },
      "Affectation d'enseignement créée."
    );
  }

  async function createYear(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runCreate("year",
      () => post<AcademicYear>("/academic-years", { label: yearLabel, start_date: yearStart, end_date: yearEnd, is_current: false }, "academic_year"),
      (value) => { setYears((rows) => [...rows, value].sort((a, b) => b.start_date.localeCompare(a.start_date))); setYearId(value.id); },
      "Année académique créée."
    );
  }

  async function createSemester(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!yearId) return;
    await runCreate("semester",
      () => post<Semester>("/semesters", {
        academic_year_id: yearId, number: Number(semesterNumber), label: semesterLabel,
        start_date: semesterStart, end_date: semesterEnd,
        exam_start_date: examStart || null, exam_end_date: examEnd || null,
      }, "semester"),
      (value) => { setSemesters((rows) => [...rows, value].sort((a, b) => a.number - b.number)); setSemesterId(value.id); },
      "Semestre créé."
    );
  }

  async function createVersion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!programId || !yearId) return;
    await runCreate("version",
      () => post<CurriculumVersion>("/curriculum-versions", {
        program_id: programId, academic_year_id: yearId, version: versionLabel,
        effective_from: versionStart, effective_to: versionEnd || null,
        total_credits: Number(versionCredits), is_published: versionPublished,
      }, "curriculum_version"),
      (value) => { setVersions((rows) => [value, ...rows]); setVersionId(value.id); },
      "Version de maquette créée."
    );
  }

  async function createUE(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!versionId || !semesterId) return;
    await runCreate("ue",
      () => post<UE>("/ues", {
        curriculum_version_id: versionId, semester_id: semesterId,
        code: ueCode.toUpperCase(), name: ueName, credits: Number(ueCredits),
        is_mandatory: ueMandatory, description: ueDescription || null,
      }, "ue"),
      (value) => { setUes((rows) => [...rows, value].sort((a, b) => a.code.localeCompare(b.code))); setUeCode(""); setUeName(""); setUeDescription(""); },
      "Unité d'enseignement créée."
    );
  }

  async function createRules(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!yearId || !programId || !versionId || existingRules) return;
    const booleanValues = [
      ruleValues.allow_credit_compensation,
      ruleValues.allow_makeup_exams,
      ruleValues.allow_repeat_year,
      ruleValues.require_all_mandatory_ue,
    ];
    const numberValues = [
      ruleValues.compensation_threshold,
      ruleValues.max_compensated_credits,
      ruleValues.makeup_grade_cap,
      ruleValues.max_repeat_count,
      ruleValues.min_credits_to_progress,
      ruleValues.ue_validation_threshold,
      ruleValues.ec_validation_threshold,
      ruleValues.enrollment_deadline_days,
      ruleValues.grade_submission_deadline_days,
    ];
    if (booleanValues.some((value) => value === null) || numberValues.some((value) => value.trim() === "" || !Number.isFinite(Number(value)))) {
      setError("Chaque règle doit être explicitement renseignée. Aucun barème ou choix par défaut n’est appliqué.");
      return;
    }
    const number = (value: string) => Number(value);
    await runCreate("rules",
      () => post<AcademicRules>("/academic-rules", {
        academic_year_id: yearId,
        program_id: programId,
        curriculum_version_id: versionId,
        allow_credit_compensation: ruleValues.allow_credit_compensation,
        compensation_threshold: number(ruleValues.compensation_threshold),
        max_compensated_credits: number(ruleValues.max_compensated_credits),
        allow_makeup_exams: ruleValues.allow_makeup_exams,
        makeup_grade_cap: number(ruleValues.makeup_grade_cap),
        allow_repeat_year: ruleValues.allow_repeat_year,
        max_repeat_count: number(ruleValues.max_repeat_count),
        min_credits_to_progress: number(ruleValues.min_credits_to_progress),
        require_all_mandatory_ue: ruleValues.require_all_mandatory_ue,
        ue_validation_threshold: number(ruleValues.ue_validation_threshold),
        ec_validation_threshold: number(ruleValues.ec_validation_threshold),
        enrollment_deadline_days: number(ruleValues.enrollment_deadline_days),
        grade_submission_deadline_days: number(ruleValues.grade_submission_deadline_days),
      }, "academic_rules"),
      (value) => setRules((rows) => [value, ...rows]),
      "Brouillon de règles créé ; aucune règle officielle n’est activée."
    );
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: "structure", label: "Facultés & formations" },
    { id: "cycles", label: "Cycles & niveaux" },
    { id: "calendar", label: "Années & semestres" },
    { id: "periods", label: "Périodes & groupes" },
    { id: "curriculum", label: "Maquettes & UE" },
    { id: "teaching", label: "Enseignements" },
    { id: "rules", label: "Règles académiques" },
  ];

  return (
    <section className={styles.manager} aria-label="Structure académique configurable">
      <div className={styles.pageHeader}>
        <div className={styles.pageIntro}>
          <h2 className={styles.title}>Université</h2>
          <p className={styles.lead}>{faculties.length} faculté{faculties.length > 1 ? "s" : ""} · {programs.length} programme{programs.length > 1 ? "s" : ""}</p>
        </div>
        <div className={styles.headerActions}>
          <ActionMenu label="Plus d'actions" items={[{ label: "Actualiser", disabled: loading || busy !== null, onSelect: () => void loadCore() }]} />
        </div>
      </div>
      <div className={styles.tabList} role="tablist" aria-label="Rubriques académiques">
        {tabs.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id}
            className={tab === item.id ? styles.tabActive : styles.tab}
            onClick={() => { setTab(item.id); setOpenForm(null); }}>{item.label}</button>
        ))}
      </div>
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      {notice ? <p className={styles.success} role="status">{notice}</p> : null}
      {loading ? <div className={styles.panel}><div className={styles.skeletonList} role="status" aria-label="Chargement de la structure">{[0,1,2].map((row) => (<div key={row} className={styles.skeletonRow}><span className={styles.skeletonAvatar} /><span className={styles.skeletonLine} /><span className={styles.skeletonLineShort} /></div>))}</div></div> : null}

      {!loading && tab === "structure" ? (
        <div className={styles.manager}>
          <div className={styles.formGrid}>
            <article className={styles.panel}>
              <div className={styles.panelHeader}><h2 className={styles.panelTitle}>Facultés</h2><button type="button" className={styles.buttonSecondary} aria-expanded={openForm === "createFaculty"} onClick={() => setOpenForm(openForm === "createFaculty" ? null : "createFaculty")}>{openForm === "createFaculty" ? "Fermer" : "Ajouter"}</button></div>
              {openForm === "createFaculty" ? (
              <form onSubmit={createFaculty} className={styles.manager}>
                <label className={styles.field}>Nom
                  <input required minLength={2} maxLength={160} className={styles.input} value={facultyName} onChange={(event) => setFacultyName(event.target.value)} />
                </label>
                <label className={styles.field}>Code (2–6 lettres)
                  <input required pattern="[A-Za-z]{2,6}" maxLength={6} className={styles.input} value={facultyCode} onChange={(event) => setFacultyCode(event.target.value)} />
                </label>
                <label className={styles.field}>Description (facultative)
                  <textarea maxLength={500} className={styles.textarea} value={facultyDescription} onChange={(event) => setFacultyDescription(event.target.value)} />
                </label>
                <button className={styles.button} type="submit" disabled={busy !== null}>{busy === "faculty" ? "Création…" : "Créer"}</button>
              </form>
              ) : null}
              <div className={styles.manager} style={{ marginTop: 14 }}>
                {faculties.map((item, index) => <div className={`${styles.listRow} u-cascade-row`} style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties} key={item.id}><strong>{item.name}</strong><span className={styles.status}>{item.code}</span></div>)}
                {!faculties.length ? <EmptyState title="Aucune faculté." /> : null}
              </div>
            </article>

            <article className={styles.panel}>
              <div className={styles.panelHeader}><h2 className={styles.panelTitle}>Départements</h2><button type="button" className={styles.buttonSecondary} aria-expanded={openForm === "createDepartment"} onClick={() => setOpenForm(openForm === "createDepartment" ? null : "createDepartment")}>{openForm === "createDepartment" ? "Fermer" : "Ajouter"}</button></div>
              {openForm === "createDepartment" ? (
              <form onSubmit={createDepartment} className={styles.manager}>
                <label className={styles.field}>Faculté
                  <select required className={styles.select} value={facultyId} onChange={(event) => setFacultyId(event.target.value)}>
                    <option value="">Choisir une faculté</option>
                    {facultyOptions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </label>
                <label className={styles.field}>Nom
                  <input required minLength={2} maxLength={160} className={styles.input} value={departmentName} onChange={(event) => setDepartmentName(event.target.value)} />
                </label>
                <label className={styles.field}>Code (2–8 lettres)
                  <input required pattern="[A-Za-z]{2,8}" maxLength={8} className={styles.input} value={departmentCode} onChange={(event) => setDepartmentCode(event.target.value)} />
                </label>
                <button className={styles.button} type="submit" disabled={busy !== null || !facultyId}>{busy === "department" ? "Création…" : "Créer"}</button>
              </form>
              ) : null}
              <div className={styles.manager} style={{ marginTop: 14 }}>
                {departmentsForFaculty.map((item, index) => <div className={`${styles.listRow} u-cascade-row`} style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties} key={item.id}><strong>{item.name}</strong><span className={styles.status}>{item.code}</span></div>)}
                {!departmentsForFaculty.length ? <EmptyState title="Aucun département pour cette faculté." /> : null}
              </div>
            </article>

            <article className={styles.panel}>
              <div className={styles.panelHeader}><h2 className={styles.panelTitle}>Niveaux LMD</h2><button type="button" className={styles.buttonSecondary} aria-expanded={openForm === "createLevel"} onClick={() => setOpenForm(openForm === "createLevel" ? null : "createLevel")}>{openForm === "createLevel" ? "Fermer" : "Ajouter"}</button></div>
              {openForm === "createLevel" ? (
              <form onSubmit={createLevel} className={styles.manager}>
                <label className={styles.field}>Cycle
                  <select className={styles.select} value={lmdLevelName} onChange={(event) => setLmdLevelName(event.target.value as typeof lmdLevelName)}>
                    <option value="Licence">Licence</option><option value="Master">Master</option><option value="Doctorat">Doctorat</option>
                  </select>
                </label>
                <label className={styles.field}>Durée standard (années)
                  <input type="number" min={1} max={12} required className={styles.input} value={levelYears} onChange={(event) => setLevelYears(event.target.value)} />
                </label>
                <button className={styles.button} type="submit" disabled={busy !== null}>{busy === "level" ? "Création…" : "Créer"}</button>
              </form>
              ) : null}
              <div className={styles.manager} style={{ marginTop: 14 }}>
                {levels.map((item, index) => <div className={`${styles.listRow} u-cascade-row`} style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties} key={item.id}><strong>{item.name}</strong><span className={styles.status}>{item.standard_duration_years} ans</span></div>)}
                {!levels.length ? <EmptyState title="Aucun niveau LMD." /> : null}
              </div>
            </article>

            <article className={styles.panel}>
              <div className={styles.panelHeader}><h2 className={styles.panelTitle}>Programmes</h2><button type="button" className={styles.buttonSecondary} aria-expanded={openForm === "createProgram"} onClick={() => setOpenForm(openForm === "createProgram" ? null : "createProgram")}>{openForm === "createProgram" ? "Fermer" : "Ajouter"}</button></div>
              {openForm === "createProgram" ? (
              <form onSubmit={createProgram} className={styles.manager}>
                <label className={styles.field}>Département
                  <select required className={styles.select} value={departmentId} onChange={(event) => setDepartmentId(event.target.value)}>
                    <option value="">Choisir un département</option>
                    {departmentsForProgram.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </label>
                <label className={styles.field}>Modèle pédagogique
                  <select className={styles.select} value={structureModel} onChange={(event) => setStructureModel(event.target.value)}>
                    {STRUCTURE_MODELS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                  </select>
                </label>
                {structureModel === "lmd" ? (
                  <label className={styles.field}>Niveau LMD
                    <select className={styles.select} value={levelId} onChange={(event) => setLevelId(event.target.value)}>
                      <option value="">Choisir un niveau</option>
                      {levels.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>
                  </label>
                ) : null}
                <label className={styles.field}>Nom du programme
                  <input required minLength={2} maxLength={160} className={styles.input} value={programName} onChange={(event) => setProgramName(event.target.value)} />
                </label>
                <label className={styles.field}>Code (2–10 lettres)
                  <input required pattern="[A-Za-z]{2,10}" maxLength={10} className={styles.input} value={programCode} onChange={(event) => setProgramCode(event.target.value)} />
                </label>
                <label className={styles.field}>Type de diplôme
                  <input required minLength={2} maxLength={80} className={styles.input} value={degreeType} onChange={(event) => setDegreeType(event.target.value)} />
                </label>
                <label className={styles.field}>Durée (périodes, facultative)
                  <input type="number" min={1} max={60} className={styles.input} value={programDuration} onChange={(event) => setProgramDuration(event.target.value)} />
                </label>
                <label className={styles.field}>Crédits requis (facultatif)
                  <input type="number" min={0} max={2000} className={styles.input} value={programCredits} onChange={(event) => setProgramCredits(event.target.value)} />
                </label>
                <label className={styles.field}>Accréditation (facultative)
                  <input maxLength={160} className={styles.input} value={accreditor} onChange={(event) => setAccreditor(event.target.value)} />
                </label>
                <button className={styles.button} type="submit" disabled={busy !== null || !departmentId || (structureModel === "lmd" && !levelId)}>{busy === "program" ? "Création…" : "Créer"}</button>
              </form>
              ) : null}
              <div className={styles.manager} style={{ marginTop: 14 }}>
                {programs.map((item, index) => <div className={`${styles.listRow} u-cascade-row`} style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties} key={item.id}><strong>{item.name}</strong><span className={styles.status}>{item.code} · {STRUCTURE_MODELS.find((model) => model.id === item.structure_model)?.label ?? item.structure_model}{item.total_credits !== null ? ` · ${item.total_credits} crédits` : ""}</span></div>)}
                {!programs.length ? <EmptyState title="Aucun programme." /> : null}
              </div>
            </article>
          </div>
        </div>
      ) : null}

      {!loading && tab === "cycles" ? (
        <div className={styles.financialGrid}>
          <article className={styles.panel}>
            <div className={styles.panelHeader}><h2 className={styles.panelTitle}>Cycles</h2><button type="button" className={styles.buttonSecondary} aria-expanded={openForm === "createCycle"} onClick={() => setOpenForm(openForm === "createCycle" ? null : "createCycle")}>{openForm === "createCycle" ? "Fermer" : "Ajouter"}</button></div>
            {openForm === "createCycle" ? (
              <form onSubmit={createCycle} className={styles.manager} style={{ marginTop: 14 }}>
              <label className={styles.field}>Code (2–16 caractères)
                <input required pattern="[A-Za-z0-9_-]{2,16}" maxLength={16} className={styles.input} value={cycleCode} onChange={(event) => setCycleCode(event.target.value)} />
              </label>
              <label className={styles.field}>Nom
                <input required minLength={2} maxLength={160} className={styles.input} value={cycleName} onChange={(event) => setCycleName(event.target.value)} />
              </label>
              <button className={styles.button} type="submit" disabled={busy !== null}>{busy === "cycle" ? "Création…" : "Créer"}</button>
            </form>
              ) : null}
            <div className={styles.manager} style={{ marginTop: 14 }}>
              {cycles.map((item, index) => <div className={`${styles.listRow} u-cascade-row`} style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties} key={item.id}><strong>{item.name}</strong><span className={styles.status}>{item.code}</span></div>)}
              {!cycles.length ? <EmptyState title="Aucun cycle personnalisé." /> : null}
            </div>
          </article>

          <article className={styles.panel}>
            <div className={styles.panelHeader}><h2 className={styles.panelTitle}>Niveaux</h2><button type="button" className={styles.buttonSecondary} aria-expanded={openForm === "createAcademicLevel"} onClick={() => setOpenForm(openForm === "createAcademicLevel" ? null : "createAcademicLevel")}>{openForm === "createAcademicLevel" ? "Fermer" : "Ajouter"}</button></div>
            {openForm === "createAcademicLevel" ? (
              <form onSubmit={createAcademicLevel} className={styles.manager} style={{ marginTop: 14 }}>
              <label className={styles.field}>Cycle (facultatif)
                <select className={styles.select} value={levelCycleId} onChange={(event) => setLevelCycleId(event.target.value)}>
                  <option value="">Aucun cycle</option>
                  {cycles.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
              <label className={styles.field}>Formation (facultatif)
                <select className={styles.select} value={levelProgramId} onChange={(event) => setLevelProgramId(event.target.value)}>
                  <option value="">Niveau global</option>
                  {programs.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
              <label className={styles.field}>Code
                <input required pattern="[A-Za-z0-9_-]{1,16}" maxLength={16} className={styles.input} value={levelCode} onChange={(event) => setLevelCode(event.target.value)} />
              </label>
              <label className={styles.field}>Nom
                <input required maxLength={160} className={styles.input} value={levelName} onChange={(event) => setLevelName(event.target.value)} />
              </label>
              <label className={styles.field}>Ordre
                <input type="number" min={0} max={1000} className={styles.input} value={levelOrder} onChange={(event) => setLevelOrder(event.target.value)} />
              </label>
              <button className={styles.button} type="submit" disabled={busy !== null}>{busy === "academic-level" ? "Création…" : "Créer"}</button>
            </form>
              ) : null}
            <div className={styles.manager} style={{ marginTop: 14 }}>
              {academicLevels.map((item, index) => <div className={`${styles.listRow} u-cascade-row`} style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties} key={item.id}><strong>{item.name}</strong><span className={styles.status}>{item.code}{item.program_id ? " · formation" : item.cycle_id ? " · cycle" : " · global"}</span></div>)}
              {!academicLevels.length ? <EmptyState title="Aucun niveau configuré." /> : null}
            </div>
          </article>
        </div>
      ) : null}

      {!loading && tab === "calendar" ? (
        <div className={styles.financialGrid}>
          <article className={styles.panel}>
            <div className={styles.panelHeader}><h2 className={styles.panelTitle}>Années</h2><button type="button" className={styles.buttonSecondary} aria-expanded={openForm === "createYear"} onClick={() => setOpenForm(openForm === "createYear" ? null : "createYear")}>{openForm === "createYear" ? "Fermer" : "Ajouter"}</button></div>
            {openForm === "createYear" ? (
              <form onSubmit={createYear} className={styles.manager}>
              <label className={styles.field}>Libellé (AAAA-AAAA)
                <input required pattern="\d{4}-\d{4}" className={styles.input} value={yearLabel} onChange={(event) => setYearLabel(event.target.value)} />
              </label>
              <div className={styles.formGrid}>
                <label className={styles.field}>Début
                  <input type="date" required className={styles.input} value={yearStart} onChange={(event) => setYearStart(event.target.value)} />
                </label>
                <label className={styles.field}>Fin
                  <input type="date" required className={styles.input} value={yearEnd} onChange={(event) => setYearEnd(event.target.value)} />
                </label>
              </div>
              <button className={styles.button} type="submit" disabled={busy !== null}>{busy === "year" ? "Création…" : "Créer"}</button>
            </form>
              ) : null}
            <div className={styles.manager} style={{ marginTop: 14 }}>
              {years.map((item) => <button type="button" key={item.id} className={item.id === yearId ? styles.selectedRow : styles.listRowButton} onClick={() => setYearId(item.id)}>
                <span><strong>{item.label}</strong><small>{dateLabel(item.start_date)} – {dateLabel(item.end_date)}</small></span>
                {item.is_current ? <span className={styles.statusSuccess}>Courante</span> : <span className={styles.status}>Sélectionner</span>}
              </button>)}
              {!years.length ? <EmptyState title="Aucune année académique." /> : null}
            </div>
          </article>

          <article className={styles.panel}>
            <div className={styles.panelHeader}><h2 className={styles.panelTitle}>Semestres</h2><button type="button" className={styles.buttonSecondary} aria-expanded={openForm === "createSemester"} onClick={() => setOpenForm(openForm === "createSemester" ? null : "createSemester")}>{openForm === "createSemester" ? "Fermer" : "Ajouter"}</button></div>
            <p className={styles.hint}>Année sélectionnée : {years.find((item) => item.id === yearId)?.label ?? "—"}</p>
            {openForm === "createSemester" ? (
              <form onSubmit={createSemester} className={styles.manager} style={{ marginTop: 14 }}>
              <label className={styles.field}>Numéro
                <select className={styles.select} value={semesterNumber} onChange={(event) => { setSemesterNumber(event.target.value); setSemesterLabel("Semestre " + event.target.value); }}>
                  <option value="1">Semestre 1</option><option value="2">Semestre 2</option>
                </select>
              </label>
              <label className={styles.field}>Libellé
                <input required maxLength={100} className={styles.input} value={semesterLabel} onChange={(event) => setSemesterLabel(event.target.value)} />
              </label>
              <div className={styles.formGrid}>
                <label className={styles.field}>Début<input type="date" required className={styles.input} value={semesterStart} onChange={(event) => setSemesterStart(event.target.value)} /></label>
                <label className={styles.field}>Fin<input type="date" required className={styles.input} value={semesterEnd} onChange={(event) => setSemesterEnd(event.target.value)} /></label>
                <label className={styles.field}>Début des examens<input type="date" className={styles.input} value={examStart} onChange={(event) => setExamStart(event.target.value)} /></label>
                <label className={styles.field}>Fin des examens<input type="date" className={styles.input} value={examEnd} onChange={(event) => setExamEnd(event.target.value)} /></label>
              </div>
              <button className={styles.button} type="submit" disabled={busy !== null || !yearId}>{busy === "semester" ? "Création…" : "Créer"}</button>
            </form>
              ) : null}
            <div className={styles.manager} style={{ marginTop: 14 }}>
              {semestersForYear.map((item) => <div className={styles.listRow} key={item.id}><strong>{item.label}</strong><span className={styles.status}>{dateLabel(item.start_date)} – {dateLabel(item.end_date)}</span></div>)}
              {!semestersForYear.length ? <EmptyState title="Aucun semestre pour cette année." /> : null}
            </div>
          </article>
        </div>
      ) : null}

      {!loading && tab === "curriculum" ? (
        <div className={styles.manager}>
          <article className={styles.panel}>
            <div className={styles.pagination}>
              <div><div className={styles.panelHeader}><h2 className={styles.panelTitle}>Maquettes</h2><button type="button" className={styles.buttonSecondary} aria-expanded={openForm === "createVersion"} onClick={() => setOpenForm(openForm === "createVersion" ? null : "createVersion")}>{openForm === "createVersion" ? "Fermer" : "Ajouter"}</button></div></div>
            </div>
            <label className={styles.field} style={{ marginTop: 14 }}>Programme
              <select className={styles.select} value={programId} onChange={(event) => setProgramId(event.target.value)}>
                <option value="">Choisir un programme</option>
                {programs.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.code}</option>)}
              </select>
            </label>
            {selectedProgram ? <p className={styles.hint}>Diplôme : {selectedProgram.degree_type} · {selectedProgram.total_credits} crédits.</p> : null}
            {openForm === "createVersion" ? (
              <form onSubmit={createVersion} className={styles.formGrid} style={{ marginTop: 14 }}>
              <label className={styles.field}>Version
                <input required maxLength={40} className={styles.input} value={versionLabel} onChange={(event) => setVersionLabel(event.target.value)} />
              </label>
              <label className={styles.field}>Année académique
                <select required className={styles.select} value={yearId} onChange={(event) => setYearId(event.target.value)}>
                  <option value="">Choisir une année</option>
                  {years.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                </select>
              </label>
              <label className={styles.field}>Date d&apos;effet
                <input type="date" required className={styles.input} value={versionStart} onChange={(event) => setVersionStart(event.target.value)} />
              </label>
              <label className={styles.field}>Fin d&apos;effet (facultative)
                <input type="date" className={styles.input} value={versionEnd} onChange={(event) => setVersionEnd(event.target.value)} />
              </label>
              <label className={styles.field}>Total de crédits
                <input type="number" min={30} max={1000} required className={styles.input} value={versionCredits} onChange={(event) => setVersionCredits(event.target.value)} />
              </label>
              <label className={styles.preferenceRow}><span>Publier la version</span><input type="checkbox" checked={versionPublished} onChange={(event) => setVersionPublished(event.target.checked)} /></label>
              <button className={styles.button} type="submit" disabled={busy !== null || !programId || !yearId}>{busy === "version" ? "Création…" : "Créer"}</button>
            </form>
              ) : null}
            <div className={styles.manager} style={{ marginTop: 14 }}>
              {loadingVersions ? <p className={styles.hint}>Chargement des versions…</p> : null}
              {versionsForProgram.map((item) => <button type="button" key={item.id} className={item.id === versionId ? styles.selectedRow : styles.listRowButton} onClick={() => setVersionId(item.id)}>
                <span><strong>{item.version}</strong><small>{dateLabel(item.effective_from)} · {item.total_credits} crédits</small></span>
                <span className={item.is_published ? styles.statusSuccess : styles.status}>{item.is_published ? "Publiée" : "Brouillon"}</span>
              </button>)}
              {!loadingVersions && !versionsForProgram.length ? <EmptyState title="Aucune version de maquette." /> : null}
            </div>
          </article>

          <article className={styles.panel}>
            <div className={styles.panelHeader}><h2 className={styles.panelTitle}>Unités d&apos;enseignement</h2><button type="button" className={styles.buttonSecondary} aria-expanded={openForm === "createUE"} onClick={() => setOpenForm(openForm === "createUE" ? null : "createUE")}>{openForm === "createUE" ? "Fermer" : "Ajouter"}</button></div>
            <p className={styles.hint}>Version sélectionnée : {selectedVersion?.version ?? "—"}</p>
            {openForm === "createUE" ? (
              <form onSubmit={createUE} className={styles.formGrid} style={{ marginTop: 14 }}>
              <label className={styles.field}>Semestre
                <select required className={styles.select} value={semesterId} onChange={(event) => setSemesterId(event.target.value)}>
                  <option value="">Choisir un semestre</option>
                  {semestersForYear.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                </select>
              </label>
              <label className={styles.field}>Code (ex. INF-101)
                <input required pattern="[A-Za-z]{2,8}-\d+" maxLength={20} className={styles.input} value={ueCode} onChange={(event) => setUeCode(event.target.value)} />
              </label>
              <label className={styles.field}>Intitulé
                <input required maxLength={160} className={styles.input} value={ueName} onChange={(event) => setUeName(event.target.value)} />
              </label>
              <label className={styles.field}>Crédits (1–30)
                <input type="number" min={1} max={30} required className={styles.input} value={ueCredits} onChange={(event) => setUeCredits(event.target.value)} />
              </label>
              <label className={styles.preferenceRow}><span>UE obligatoire</span><input type="checkbox" checked={ueMandatory} onChange={(event) => setUeMandatory(event.target.checked)} /></label>
              <label className={styles.field}>Description (facultative)
                <textarea maxLength={500} className={styles.textarea} value={ueDescription} onChange={(event) => setUeDescription(event.target.value)} />
              </label>
              <button className={styles.button} type="submit" disabled={busy !== null || !versionId || !semesterId}>{busy === "ue" ? "Création…" : "Créer"}</button>
            </form>
              ) : null}
            <div className={styles.tableWrap} style={{ marginTop: 14 }}>
              <table className={styles.table}>
                <thead><tr><th>Code</th><th>Unité d&apos;enseignement</th><th>Crédits</th><th>Type</th></tr></thead>
                <tbody>
                  {ues.map((item) => <tr key={item.id}><td><strong>{item.code}</strong></td><td>{item.name}</td><td>{item.credits}</td><td>{item.is_mandatory ? "Obligatoire" : "Optionnelle"}</td></tr>)}
                  {!loadingUes && !ues.length ? <tr><td colSpan={4} className={styles.empty}>Aucune UE dans cette maquette.</td></tr> : null}
                </tbody>
              </table>
            </div>
          </article>
        </div>
      ) : null}

      {!loading && tab === "periods" ? (
        <div className={styles.financialGrid}>
          <article className={styles.panel}>
            <div className={styles.panelHeader}><h2 className={styles.panelTitle}>Périodes</h2><button type="button" className={styles.buttonSecondary} aria-expanded={openForm === "createPeriod"} onClick={() => setOpenForm(openForm === "createPeriod" ? null : "createPeriod")}>{openForm === "createPeriod" ? "Fermer" : "Ajouter"}</button></div>
            {openForm === "createPeriod" ? (
              <form onSubmit={createPeriod} className={styles.manager} style={{ marginTop: 14 }}>
              <label className={styles.field}>Formation (facultatif)
                <select className={styles.select} value={periodProgramId} onChange={(event) => setPeriodProgramId(event.target.value)}>
                  <option value="">Période commune à l&apos;année</option>
                  {programs.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
              <label className={styles.field}>Type
                <select className={styles.select} value={periodType} onChange={(event) => setPeriodType(event.target.value)}>
                  {PERIOD_TYPES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                </select>
              </label>
              <label className={styles.field}>Code
                <input required pattern="[A-Za-z0-9_-]{1,24}" maxLength={24} className={styles.input} value={periodCode} onChange={(event) => setPeriodCode(event.target.value)} />
              </label>
              <label className={styles.field}>Libellé
                <input required maxLength={160} className={styles.input} value={periodLabel} onChange={(event) => setPeriodLabel(event.target.value)} />
              </label>
              <label className={styles.field}>Ordre
                <input type="number" min={1} max={60} className={styles.input} value={periodSequence} onChange={(event) => setPeriodSequence(event.target.value)} />
              </label>
              <div className={styles.formGrid}>
                <label className={styles.field}>Début<input type="date" required className={styles.input} value={periodStart} onChange={(event) => setPeriodStart(event.target.value)} /></label>
                <label className={styles.field}>Fin<input type="date" required className={styles.input} value={periodEnd} onChange={(event) => setPeriodEnd(event.target.value)} /></label>
              </div>
              <button className={styles.button} type="submit" disabled={busy !== null || !yearId || !periodStart || !periodEnd}>{busy === "period" ? "Création…" : "Créer"}</button>
            </form>
              ) : null}
            <div className={styles.manager} style={{ marginTop: 14 }}>
              {periods.map((item) => <div className={styles.listRow} key={item.id}><strong>{item.label}</strong><span className={styles.status}>{item.period_type} · {dateLabel(item.start_date)} – {dateLabel(item.end_date)}</span></div>)}
              {!periods.length ? <EmptyState title="Aucune période pour cette année." /> : null}
            </div>
          </article>

          <article className={styles.panel}>
            <div className={styles.panelHeader}><h2 className={styles.panelTitle}>Groupes</h2><button type="button" className={styles.buttonSecondary} aria-expanded={openForm === "createGroup"} onClick={() => setOpenForm(openForm === "createGroup" ? null : "createGroup")}>{openForm === "createGroup" ? "Fermer" : "Ajouter"}</button></div>
            {openForm === "createGroup" ? (
              <form onSubmit={createGroup} className={styles.manager} style={{ marginTop: 14 }}>
              <label className={styles.field}>Formation
                <select required className={styles.select} value={groupProgramId} onChange={(event) => { setGroupProgramId(event.target.value); setGroupVersionId(""); }}>
                  <option value="">Choisir une formation</option>
                  {programs.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
              <label className={styles.field}>Niveau (facultatif)
                <select className={styles.select} value={groupLevelId} onChange={(event) => setGroupLevelId(event.target.value)}>
                  <option value="">Aucun niveau</option>
                  {academicLevels.filter((item) => !item.program_id || item.program_id === groupProgramId).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
              <label className={styles.field}>Maquette (facultative)
                <select className={styles.select} value={groupVersionId} onChange={(event) => setGroupVersionId(event.target.value)}>
                  <option value="">Aucune maquette</option>
                  {versions.filter((item) => item.program_id === groupProgramId).map((item) => <option key={item.id} value={item.id}>{item.version}</option>)}
                </select>
              </label>
              <label className={styles.field}>Code
                <input required pattern="[A-Za-z0-9_-]{1,24}" maxLength={24} className={styles.input} value={groupCode} onChange={(event) => setGroupCode(event.target.value)} />
              </label>
              <label className={styles.field}>Nom
                <input required maxLength={160} className={styles.input} value={groupName} onChange={(event) => setGroupName(event.target.value)} />
              </label>
              <label className={styles.field}>Capacité (facultative)
                <input type="number" min={1} max={10000} className={styles.input} value={groupCapacity} onChange={(event) => setGroupCapacity(event.target.value)} />
              </label>
              <button className={styles.button} type="submit" disabled={busy !== null || !yearId || !groupProgramId}>{busy === "group" ? "Création…" : "Créer"}</button>
            </form>
              ) : null}
            <div className={styles.manager} style={{ marginTop: 14 }}>
              {groups.map((item) => <div className={styles.listRow} key={item.id}><strong>{item.name}</strong><span className={styles.status}>{item.code}{item.capacity ? ` · ${item.capacity} places` : ""}</span></div>)}
              {!groups.length ? <EmptyState title="Aucun groupe pour cette année." /> : null}
            </div>
          </article>
        </div>
      ) : null}

      {!loading && tab === "teaching" ? (
        <div className={styles.manager}>
          <article className={styles.panel}>
            <h2 className={styles.panelTitle}>Affectations</h2>
            <div className={styles.formGrid} style={{ marginTop: 14 }}>
              <label className={styles.field}>Formation
                <select className={styles.select} value={programId} onChange={(event) => setProgramId(event.target.value)}>
                  <option value="">Choisir une formation</option>
                  {programs.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
              <label className={styles.field}>Maquette
                <select className={styles.select} value={versionId} onChange={(event) => setVersionId(event.target.value)}>
                  <option value="">Choisir une version</option>
                  {versionsForProgram.map((item) => <option key={item.id} value={item.id}>{item.version}</option>)}
                </select>
              </label>
            </div>
            {openForm === "createAssignment" ? (
              <form onSubmit={createAssignment} className={styles.manager} style={{ marginTop: 14 }}>
              <label className={styles.field}>Enseignant
                <select required className={styles.select} value={assignmentTeacherId} onChange={(event) => setAssignmentTeacherId(event.target.value)}>
                  <option value="">Choisir un enseignant</option>
                  {teachers.map((item) => <option key={item.id} value={item.id}>{[item.prenom, item.nom].filter(Boolean).join(" ")}</option>)}
                </select>
              </label>
              <label className={styles.field}>UE
                <select required className={styles.select} value={assignmentUeId} onChange={(event) => setAssignmentUeId(event.target.value)}>
                  <option value="">Choisir une UE</option>
                  {ues.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}
                </select>
              </label>
              <label className={styles.field}>Période (facultative)
                <select className={styles.select} value={assignmentPeriodId} onChange={(event) => setAssignmentPeriodId(event.target.value)}>
                  <option value="">Toute l&apos;année</option>
                  {periods.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                </select>
              </label>
              <label className={styles.field}>Rôle
                <select className={styles.select} value={assignmentRole} onChange={(event) => setAssignmentRole(event.target.value)}>
                  <option value="responsible">Responsable</option>
                  <option value="lecturer">Chargé de cours</option>
                  <option value="assistant">Assistant</option>
                  <option value="examiner">Examinateur</option>
                </select>
              </label>
              <div className={styles.formGrid}>
                <label className={styles.field}>Heures CM<input type="number" min={0} max={2000} className={styles.input} value={assignmentHoursCm} onChange={(event) => setAssignmentHoursCm(event.target.value)} /></label>
                <label className={styles.field}>Heures TD<input type="number" min={0} max={2000} className={styles.input} value={assignmentHoursTd} onChange={(event) => setAssignmentHoursTd(event.target.value)} /></label>
                <label className={styles.field}>Heures TP<input type="number" min={0} max={2000} className={styles.input} value={assignmentHoursTp} onChange={(event) => setAssignmentHoursTp(event.target.value)} /></label>
              </div>
              <button className={styles.button} type="submit" disabled={busy !== null || !yearId || !assignmentTeacherId || !assignmentUeId}>{busy === "assignment" ? "Affectation…" : "Affecter"}</button>
            </form>
              ) : null}
            <div className={styles.tableWrap} style={{ marginTop: 14 }}>
              <table className={styles.table}>
                <thead><tr><th>Enseignant</th><th>UE</th><th>Rôle</th><th>Volumes</th></tr></thead>
                <tbody>
                  {assignments.map((item) => {
                    const teacher = teachers.find((row) => row.id === item.teacher_id);
                    const ue = ues.find((row) => row.id === item.ue_id);
                    return <tr key={item.id}><td>{teacher ? [teacher.prenom, teacher.nom].filter(Boolean).join(" ") : "—"}</td><td>{ue ? `${ue.code} · ${ue.name}` : "—"}</td><td>{item.assignment_role}</td><td>{item.hours_cm} CM · {item.hours_td} TD · {item.hours_tp} TP</td></tr>;
                  })}
                  {!assignments.length ? <tr><td colSpan={4} className={styles.empty}>Aucune affectation pour cette année.</td></tr> : null}
                </tbody>
              </table>
            </div>
          </article>
        </div>
      ) : null}

      {!loading && tab === "rules" ? (
        <article className={styles.panel}>
          <h2 className={styles.panelTitle}>Règles</h2>
          <div className={styles.formGrid} style={{ marginTop: 14 }}>
            <label className={styles.field}>Programme
              <select className={styles.select} value={programId} onChange={(event) => setProgramId(event.target.value)}>
                <option value="">Choisir un programme</option>
                {programs.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <label className={styles.field}>Version de maquette
              <select className={styles.select} value={versionId} onChange={(event) => setVersionId(event.target.value)}>
                <option value="">Choisir une version</option>
                {versionsForProgram.map((item) => <option key={item.id} value={item.id}>{item.version}</option>)}
              </select>
            </label>
            <label className={styles.field}>Année académique
              <select className={styles.select} value={yearId} onChange={(event) => setYearId(event.target.value)}>
                <option value="">Choisir une année</option>
                {years.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </label>
          </div>
          {existingRules ? (
            <div className={styles.manager} style={{ marginTop: 14 }}>
              <span className={existingRules.is_active ? styles.statusSuccess : styles.status}> {existingRules.is_active ? "Règles validées et actives" : "Brouillon — en attente de validation officielle"}</span>
              <div className={styles.formGrid}>
                <div><span className={styles.muted}>Seuil UE</span><strong>{existingRules.ue_validation_threshold === null ? "Non défini" : `${existingRules.ue_validation_threshold}/20`}</strong></div>
                <div><span className={styles.muted}>Seuil EC</span><strong>{existingRules.ec_validation_threshold === null ? "Non défini" : `${existingRules.ec_validation_threshold}/20`}</strong></div>
                <div><span className={styles.muted}>Compensation</span><strong>{existingRules.allow_credit_compensation === null ? "Non défini" : existingRules.allow_credit_compensation ? "Autorisée" : "Non autorisée"}</strong></div>
                <div><span className={styles.muted}>Rattrapage</span><strong>{existingRules.allow_makeup_exams === null ? "Non défini" : existingRules.allow_makeup_exams ? "Autorisé" : "Non autorisé"}</strong></div>
                <div><span className={styles.muted}>Redoublement</span><strong>{existingRules.allow_repeat_year === null ? "Non défini" : existingRules.allow_repeat_year ? "Autorisé" : "Non autorisé"}</strong></div>
                <div><span className={styles.muted}>Crédits minimum</span><strong>{existingRules.min_credits_to_progress ?? "Non défini"}</strong></div>
              </div>
            </div>
          ) : !programId || !versionId || !yearId ? (
            <p className={styles.hint}>Sélectionnez un programme, une version de maquette et une année pour configurer les règles correspondantes.</p>
          ) : openForm === "createRules" ? (
              <form onSubmit={createRules} className={styles.manager} style={{ marginTop: 16 }}>
              <div className={styles.formGrid}>
                {([
                  ["compensation_threshold","Seuil de compensation (0–20)",0,20],
                  ["max_compensated_credits","Crédits compensés maximum",0,300],
                  ["makeup_grade_cap","Note maximale après rattrapage",0,20],
                  ["max_repeat_count","Redoublements maximum",0,20],
                  ["min_credits_to_progress","Crédits minimum pour progresser",0,300],
                  ["ue_validation_threshold","Seuil de validation UE",0,20],
                  ["ec_validation_threshold","Seuil de validation EC",0,20],
                  ["enrollment_deadline_days","Délai d'inscription (jours)",0,365],
                  ["grade_submission_deadline_days","Délai de remise des notes (jours)",0,365],
                ] as const).map(([key,label,min,max]) => (
                  <label className={styles.field} key={key}>{label}
                    <input type="number" min={min} max={max} step="0.5" className={styles.input} value={ruleValues[key]} onChange={(event) => setRuleValues((current) => ({ ...current, [key]: event.target.value }))} />
                  </label>
                ))}
              </div>
              <div className={styles.preferenceGroup}>
                {([
                  ["allow_credit_compensation","Autoriser la compensation"],
                  ["allow_makeup_exams","Autoriser les examens de rattrapage"],
                  ["allow_repeat_year","Autoriser le redoublement"],
                  ["require_all_mandatory_ue","Exiger toutes les UE obligatoires"],
                ] as const).map(([key,label]) => (
                  <label className={styles.preferenceRow} key={key}>
                    <span>{label}</span>
                    <select className={styles.select} value={ruleValues[key] === null ? "" : ruleValues[key] ? "true" : "false"}
                      onChange={(event) => setRuleValues((current) => ({ ...current, [key]: event.target.value === "" ? null : event.target.value === "true" }))}>
                      <option value="">À définir</option>
                      <option value="true">Oui</option>
                      <option value="false">Non</option>
                    </select>
                  </label>
                ))}
              </div>
              <button className={styles.button} type="submit" disabled={busy !== null || !yearId || !programId || !versionId}>{busy === "rules" ? "Création…" : "Enregistrer"}</button>
            </form>
          ) : null}
        </article>
      ) : null}

      <div className={styles.actions}>
      </div>
    </section>
  );
}
