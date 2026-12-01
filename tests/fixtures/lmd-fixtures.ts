/**
 * LMD Fixtures — Génération déterministe de données académiques synthétiques pour les tests CI.
 *
 * Deux établissements fictifs avec structures LMD indépendantes :
 * - "Université Alpha" (slug: universite-alpha)
 * - "Institut Beta" (slug: institut-beta)
 *
 * Aucune donnée personnelle réelle. Génération déterministe via seed.
 */

/** Génère un UUID déterministe à partir d'un seed et d'un contexte. */
function deterministicUUID(seed: string, context: string): string {
  let hash = 0;
  const input = seed + context;
  for (let i = 0; i < input.length; i++) {
    hash = ((hash << 5) - hash) + input.charCodeAt(i);
    hash |= 0;
  }
  const hex = Math.abs(hash).toString(16).padStart(8, "0");
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13,15)}-8${hex.slice(15,18)}-${hex.slice(18,30).padEnd(12,"0")}`;
}

interface SchoolFixture {
  id: string;
  name: string;
  slug: string;
  status: "active";
  is_demo: boolean;
}

interface FacultyFixture {
  id: string;
  school_id: string;
  name: string;
  code: string;
  description: string;
  is_active: boolean;
}

interface DepartmentFixture {
  id: string;
  faculty_id: string;
  school_id: string;
  name: string;
  code: string;
  head_teacher_id: string | null;
  is_active: boolean;
}

interface LMDLevelFixture {
  id: string;
  school_id: string;
  name: "Licence" | "Master" | "Doctorat";
  code: "L" | "M" | "D";
  cycle_order: 1 | 2 | 3;
  standard_duration_years: number;
}

interface ProgramFixture {
  id: string;
  school_id: string;
  department_id: string;
  lmd_level_id: string;
  name: string;
  code: string;
  degree_type: "Licence" | "Master" | "Doctorat" | "Diplôme universitaire" | "Certificat";
  accreditor: string | null;
  standard_duration_semesters: number;
  total_credits: number;
  is_active: boolean;
}

interface AcademicYearFixture {
  id: string;
  school_id: string;
  label: string;
  start_date: string;
  end_date: string;
  is_current: boolean;
}

interface SemesterFixture {
  id: string;
  academic_year_id: string;
  number: 1 | 2;
  label: string;
  start_date: string;
  end_date: string;
  exam_start_date: string | null;
  exam_end_date: string | null;
}

interface CurriculumVersionFixture {
  id: string;
  program_id: string;
  version: string;
  academic_year_id: string;
  effective_from: string;
  effective_to: string | null;
  total_credits: number;
  is_published: boolean;
}

interface UEFixture {
  id: string;
  curriculum_version_id: string;
  semester_id: string;
  code: string;
  name: string;
  credits: number;
  is_mandatory: boolean;
  department_id: string | null;
  coordinator_teacher_id: string | null;
  description: string | null;
}

interface ECFixture {
  id: string;
  ue_id: string;
  code: string;
  name: string;
  credits: number;
  volume_horaire_cm: number;
  volume_horaire_td: number;
  volume_horaire_tp: number;
  teacher_id: string | null;
  salle_id: string | null;
  evaluation_type: "examen_terminal" | "controle_continu" | "projet" | "memoire" | "stage" | "oral" | null;
}

interface AcademicRulesFixture {
  id: string;
  school_id: string;
  academic_year_id: string;
  allow_credit_compensation: boolean;
  compensation_threshold: number;
  max_compensated_credits: number;
  allow_makeup_exams: boolean;
  makeup_grade_cap: number;
  allow_repeat_year: boolean;
  max_repeat_count: number;
  min_credits_to_progress: number;
  require_all_mandatory_ue: boolean;
  ue_validation_threshold: number;
  ec_validation_threshold: number;
  enrollment_deadline_days: number;
  grade_submission_deadline_days: number;
}

const LMD_SEED = "univia-lmd-fixtures-2026";

function genSchools(): SchoolFixture[] {
  return [
    {
      id: deterministicUUID(LMD_SEED, "school-alpha"),
      name: "Université Alpha",
      slug: "universite-alpha",
      status: "active",
      is_demo: false,
    },
    {
      id: deterministicUUID(LMD_SEED, "school-beta"),
      name: "Institut Beta",
      slug: "institut-beta",
      status: "active",
      is_demo: false,
    },
  ];
}

function genFaculties(schools: SchoolFixture[]): FacultyFixture[] {
  const result: FacultyFixture[] = [];
  for (const school of schools) {
    const faculties = school.slug === "universite-alpha"
      ? [
          { name: "Faculté des Sciences et Technologies", code: "FST", desc: "Sciences fondamentales et appliquées" },
          { name: "Faculté de Droit et Sciences Politiques", code: "FDSP", desc: "Droit, sciences politiques, relations internationales" },
          { name: "Faculté d'Économie et Gestion", code: "FEG", desc: "Économie, gestion, comptabilité, finance" },
        ]
      : [
          { name: "Institut de Management", code: "IM", desc: "Management, entrepreneuriat, ressources humaines" },
          { name: "École d'Ingénieurs", code: "EI", desc: "Génie civil, électrique, informatique, télécommunications" },
          { name: "Département Sciences de la Santé", code: "DSS", desc: "Sciences infirmières, santé publique, sage-femme" },
        ];

    for (const f of faculties) {
      result.push({
        id: deterministicUUID(LMD_SEED, `faculty-${school.slug}-${f.code}`),
        school_id: school.id,
        name: f.name,
        code: f.code,
        description: f.desc,
        is_active: true,
      });
    }
  }
  return result;
}

function genDepartments(schools: SchoolFixture[], faculties: FacultyFixture[]): DepartmentFixture[] {
  const result: DepartmentFixture[] = [];
  for (const school of schools) {
    const schoolFaculties = faculties.filter(f => f.school_id === school.id);
    for (const faculty of schoolFaculties) {
      const depts = school.slug === "universite-alpha"
        ? (faculty.code === "FST"
            ? [
                { name: "Département de Mathématiques", code: "MATH", parent: "FST" },
                { name: "Département de Physique-Chimie", code: "PHCH", parent: "FST" },
                { name: "Département d'Informatique", code: "INFO", parent: "FST" },
              ]
            : faculty.code === "FDSP"
              ? [
                  { name: "Département de Droit Privé", code: "DPRI", parent: "FDSP" },
                  { name: "Département de Droit Public", code: "DPUB", parent: "FDSP" },
                ]
              : [
                  { name: "Département d'Économie", code: "ECO", parent: "FEG" },
                  { name: "Département de Gestion", code: "GES", parent: "FEG" },
                ])
        : (faculty.code === "IM"
            ? [
                { name: "Département Management Stratégique", code: "DMS", parent: "IM" },
                { name: "Département RH & Organisation", code: "DRH", parent: "IM" },
              ]
            : faculty.code === "EI"
              ? [
                  { name: "Département Génie Civil", code: "DGC", parent: "EI" },
                  { name: "Département Génie Électrique", code: "DGE", parent: "EI" },
                  { name: "Département Informatique & Télécoms", code: "DIT", parent: "EI" },
                ]
              : [
                  { name: "Département Sciences Infirmières", code: "DSI", parent: "DSS" },
                  { name: "Département Santé Publique", code: "DSP", parent: "DSS" },
                ]);

      for (const d of depts) {
        result.push({
          id: deterministicUUID(LMD_SEED, `dept-${school.slug}-${faculty.code}-${d.code}`),
          faculty_id: faculty.id,
          school_id: school.id,
          name: d.name,
          code: d.code,
          head_teacher_id: null,
          is_active: true,
        });
      }
    }
  }
  return result;
}

function genLMDLevels(schools: SchoolFixture[]): LMDLevelFixture[] {
  const result: LMDLevelFixture[] = [];
  const levels: LMDLevelFixture["name"][] = ["Licence", "Master", "Doctorat"];
  const codes: LMDLevelFixture["code"][] = ["L", "M", "D"];
  for (const school of schools) {
    for (let i = 0; i < 3; i++) {
      result.push({
        id: deterministicUUID(LMD_SEED, `lmd-level-${school.slug}-${codes[i]}`),
        school_id: school.id,
        name: levels[i],
        code: codes[i],
        cycle_order: (i + 1) as 1 | 2 | 3,
        standard_duration_years: i === 0 ? 3 : i === 1 ? 2 : 3,
      });
    }
  }
  return result;
}

function genPrograms(schools: SchoolFixture[], departments: DepartmentFixture[], lmdLevels: LMDLevelFixture[]): ProgramFixture[] {
  const result: ProgramFixture[] = [];
  for (const school of schools) {
    const schoolLevels = lmdLevels.filter(l => l.school_id === school.id);

    const programs = school.slug === "universite-alpha"
      ? [
          { name: "Licence Mathématiques-Informatique", deptCode: "MATH", level: "L", code: "MATH-L", deg: "Licence", dur: 6, cred: 180 },
          { name: "Licence Physique-Chimie", deptCode: "PHCH", level: "L", code: "PHCH-L", deg: "Licence", dur: 6, cred: 180 },
          { name: "Licence Informatique", deptCode: "INFO", level: "L", code: "INFO-L", deg: "Licence", dur: 6, cred: 180 },
          { name: "Licence Droit Privé", deptCode: "DPRI", level: "L", code: "DPRI-L", deg: "Licence", dur: 6, cred: 180 },
          { name: "Licence Droit Public", deptCode: "DPUB", level: "L", code: "DPUB-L", deg: "Licence", dur: 6, cred: 180 },
          { name: "Licence Économie", deptCode: "ECO", level: "L", code: "ECO-L", deg: "Licence", dur: 6, cred: 180 },
          { name: "Licence Gestion", deptCode: "GES", level: "L", code: "GES-L", deg: "Licence", dur: 6, cred: 180 },
          { name: "Master Informatique", deptCode: "INFO", level: "M", code: "INFO-M", deg: "Master", dur: 4, cred: 120 },
          { name: "Master Droit des Affaires", deptCode: "DPRI", level: "M", code: "DPRI-M", deg: "Master", dur: 4, cred: 120 },
          { name: "Master Finance", deptCode: "ECO", level: "M", code: "FIN-M", deg: "Master", dur: 4, cred: 120 },
          { name: "Doctorat Informatique", deptCode: "INFO", level: "D", code: "INFO-D", deg: "Doctorat", dur: 6, cred: 180 },
          { name: "Doctorat Droit", deptCode: "DPRI", level: "D", code: "DPRI-D", deg: "Doctorat", dur: 6, cred: 180 },
        ]
      : [
          { name: "Licence Management", deptCode: "DMS", level: "L", code: "MGMT-L", deg: "Licence", dur: 6, cred: 180 },
          { name: "Licence Ressources Humaines", deptCode: "DRH", level: "L", code: "RH-L", deg: "Licence", dur: 6, cred: 180 },
          { name: "Licence Génie Civil", deptCode: "DGC", level: "L", code: "GC-L", deg: "Licence", dur: 6, cred: 180 },
          { name: "Licence Génie Électrique", deptCode: "DGE", level: "L", code: "GE-L", deg: "Licence", dur: 6, cred: 180 },
          { name: "Licence Informatique", deptCode: "DIT", level: "L", code: "INFO-L", deg: "Licence", dur: 6, cred: 180 },
          { name: "Licence Sciences Infirmières", deptCode: "DSI", level: "L", code: "SI-L", deg: "Licence", dur: 6, cred: 180 },
          { name: "Licence Santé Publique", deptCode: "DSP", level: "L", code: "SP-L", deg: "Licence", dur: 6, cred: 180 },
          { name: "Master Management Stratégique", deptCode: "DMS", level: "M", code: "MGMT-M", deg: "Master", dur: 4, cred: 120 },
          { name: "Master Génie Civil", deptCode: "DGC", level: "M", code: "GC-M", deg: "Master", dur: 4, cred: 120 },
          { name: "Master Informatique", deptCode: "DIT", level: "M", code: "INFO-M", deg: "Master", dur: 4, cred: 120 },
          { name: "Doctorat Management", deptCode: "DMS", level: "D", code: "MGMT-D", deg: "Doctorat", dur: 6, cred: 180 },
          { name: "Doctorat Informatique", deptCode: "DIT", level: "D", code: "INFO-D", deg: "Doctorat", dur: 6, cred: 180 },
        ];

    for (const p of programs) {
      const dept = departments.find(d => d.school_id === school.id && d.code === p.deptCode);
      const level = schoolLevels.find(l => l.code === p.level);
      if (!dept || !level) continue;

      result.push({
        id: deterministicUUID(LMD_SEED, `program-${school.slug}-${p.code}`),
        school_id: school.id,
        department_id: dept.id,
        lmd_level_id: level.id,
        name: p.name,
        code: p.code,
        degree_type: p.deg as ProgramFixture["degree_type"],
        accreditor: "CAMES",
        standard_duration_semesters: p.dur,
        total_credits: p.cred,
        is_active: true,
      });
    }
  }
  return result;
}

function genAcademicYears(schools: SchoolFixture[]): AcademicYearFixture[] {
  const result: AcademicYearFixture[] = [];
  for (const school of schools) {
    result.push({
      id: deterministicUUID(LMD_SEED, `ay-${school.slug}-2025-2026`),
      school_id: school.id,
      label: "2025-2026",
      start_date: "2025-09-01",
      end_date: "2026-07-31",
      is_current: false,
    });
    result.push({
      id: deterministicUUID(LMD_SEED, `ay-${school.slug}-2026-2027`),
      school_id: school.id,
      label: "2026-2027",
      start_date: "2026-09-01",
      end_date: "2027-07-31",
      is_current: true,
    });
  }
  return result;
}

function genSemesters(academicYears: AcademicYearFixture[]): SemesterFixture[] {
  const result: SemesterFixture[] = [];
  for (const ay of academicYears) {
    result.push({
      id: deterministicUUID(LMD_SEED, `sem-${ay.id}-1`),
      academic_year_id: ay.id,
      number: 1,
      label: `S1 ${ay.label}`,
      start_date: ay.start_date,
      end_date: new Date(ay.start_date).getTime() > 0
        ? new Date(new Date(ay.start_date).getTime() + 119 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
        : "2026-12-31",
      exam_start_date: new Date(ay.start_date).getTime() > 0
        ? new Date(new Date(ay.start_date).getTime() + 110 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
        : "2026-12-15",
      exam_end_date: new Date(ay.start_date).getTime() > 0
        ? new Date(new Date(ay.start_date).getTime() + 130 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
        : "2027-01-15",
    });
    result.push({
      id: deterministicUUID(LMD_SEED, `sem-${ay.id}-2`),
      academic_year_id: ay.id,
      number: 2,
      label: `S2 ${ay.label}`,
      start_date: new Date(ay.start_date).getTime() > 0
        ? new Date(new Date(ay.start_date).getTime() + 140 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
        : "2027-01-15",
      end_date: ay.end_date,
      exam_start_date: new Date(ay.end_date).getTime() > 0
        ? new Date(new Date(ay.end_date).getTime() - 50 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
        : "2027-06-01",
      exam_end_date: new Date(ay.end_date).getTime() > 0
        ? new Date(new Date(ay.end_date).getTime() - 20 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
        : "2027-06-30",
    });
  }
  return result;
}

function genCurriculumVersions(programs: ProgramFixture[], academicYears: AcademicYearFixture[]): CurriculumVersionFixture[] {
  const result: CurriculumVersionFixture[] = [];
  for (const program of programs) {
    const ay = academicYears.find(ay => ay.school_id === program.school_id && ay.is_current);
    if (!ay) continue;

    result.push({
      id: deterministicUUID(LMD_SEED, `cv-${program.id}-v1`),
      program_id: program.id,
      version: "2026-v1",
      academic_year_id: ay.id,
      effective_from: ay.start_date,
      effective_to: null,
      total_credits: program.total_credits,
      is_published: true,
    });
  }
  return result;
}

function genUES(curriculumVersions: CurriculumVersionFixture[], semesters: SemesterFixture[], departments: DepartmentFixture[]): UEFixture[] {
  const result: UEFixture[] = [];
  const ueTemplates: Array<{ code: string; name: string; credits: number; deptCode: string }> = [
    { code: "MATH-101", name: "Analyse 1", credits: 6, deptCode: "MATH" },
    { code: "MATH-102", name: "Algèbre Linéaire", credits: 6, deptCode: "MATH" },
    { code: "INFO-101", name: "Algorithmique", credits: 6, deptCode: "INFO" },
    { code: "INFO-102", name: "Programmation Orientée Objet", credits: 6, deptCode: "INFO" },
    { code: "PHCH-101", name: "Mécanique Classique", credits: 6, deptCode: "PHCH" },
    { code: "DPRI-101", name: "Introduction au Droit", credits: 4, deptCode: "DPRI" },
    { code: "DPRI-102", name: "Droit Constitutionnel", credits: 4, deptCode: "DPRI" },
    { code: "ECO-101", name: "Microéconomie", credits: 5, deptCode: "ECO" },
    { code: "ECO-102", name: "Macroéconomie", credits: 5, deptCode: "ECO" },
    { code: "GES-101", name: "Comptabilité Générale", credits: 5, deptCode: "GES" },
    { code: "MGMT-101", name: "Management des Organisations", credits: 4, deptCode: "DMS" },
    { code: "RH-101", name: "Gestion des Ressources Humaines", credits: 5, deptCode: "DRH" },
    { code: "GC-101", name: "Mécanique des Sols", credits: 5, deptCode: "DGC" },
    { code: "GE-101", name: "Électromagnétisme", credits: 5, deptCode: "DGE" },
    { code: "SI-101", name: "Soins Infirmiers Fondamentaux", credits: 6, deptCode: "DSI" },
    { code: "SP-101", name: "Épidémiologie", credits: 4, deptCode: "DSP" },
  ];

  for (const cv of curriculumVersions) {
    // Pour simplifier, on crée 4-5 UE par version maquette
    for (let i = 0; i < Math.min(5, ueTemplates.length); i++) {
      const tpl = ueTemplates[i];
      const dept = departments.find(d => d.code === tpl.deptCode);
      const sem = semesters.find(s => s.number === 1 && semesters.find(sy => sy.academic_year_id === curriculumVersions.find(c => c.id === cv.id)?.academic_year_id));
      const semesterId = sem?.id || semesters[0]?.id;
      if (!semesterId) continue;

      result.push({
        id: deterministicUUID(LMD_SEED, `ue-${cv.id}-${tpl.code}`),
        curriculum_version_id: cv.id,
        semester_id: semesterId,
        code: tpl.code,
        name: tpl.name,
        credits: tpl.credits,
        is_mandatory: true,
        department_id: dept?.id || null,
        coordinator_teacher_id: null,
        description: `UE fondamentale de ${tpl.name}`,
      });
    }
  }
  return result;
}

function genECs(ues: UEFixture[]): ECFixture[] {
  const result: ECFixture[] = [];
  for (const ue of ues) {
    // 2-3 EC par UE
    const ecCount = 2 + (ues.indexOf(ue) % 2);
    for (let i = 1; i <= ecCount; i++) {
      result.push({
        id: deterministicUUID(LMD_SEED, `ec-${ue.id}-${i}`),
        ue_id: ue.id,
        code: `${ue.code}-${i.toString().padStart(2, "0")}`,
        name: `${ue.name} - Partie ${i}`,
        credits: Math.ceil(ue.credits / ecCount),
        volume_horaire_cm: 12 + (i * 4),
        volume_horaire_td: 8 + (i * 4),
        volume_horaire_tp: i === 1 ? 0 : 8,
        teacher_id: null,
        salle_id: null,
        evaluation_type: i === 1 ? "examen_terminal" : "controle_continu",
      });
    }
  }
  return result;
}

function genAcademicRules(schools: SchoolFixture[], academicYears: AcademicYearFixture[]): AcademicRulesFixture[] {
  const result: AcademicRulesFixture[] = [];
  for (const school of schools) {
    for (const ay of academicYears.filter(a => a.school_id === school.id)) {
      result.push({
        id: deterministicUUID(LMD_SEED, `rules-${school.id}-${ay.id}`),
        school_id: school.id,
        academic_year_id: ay.id,
        allow_credit_compensation: true,
        compensation_threshold: 10.0,
        max_compensated_credits: 12,
        allow_makeup_exams: true,
        makeup_grade_cap: 12.0,
        allow_repeat_year: true,
        max_repeat_count: 1,
        min_credits_to_progress: 45,
        require_all_mandatory_ue: true,
        ue_validation_threshold: 10.0,
        ec_validation_threshold: 10.0,
        enrollment_deadline_days: 30,
        grade_submission_deadline_days: 15,
      });
    }
  }
  return result;
}

/**
 * Génère toutes les fixtures LMD pour les tests CI.
 * Retourne un objet avec toutes les collections, prêt à être inséré en base.
 */
export function generateLMDFixtures() {
  const schools = genSchools();
  const faculties = genFaculties(schools);
  const departments = genDepartments(schools, faculties);
  const lmdLevels = genLMDLevels(schools);
  const programs = genPrograms(schools, departments, lmdLevels);
  const academicYears = genAcademicYears(schools);
  const semesters = genSemesters(academicYears);
  const curriculumVersions = genCurriculumVersions(programs, academicYears);
  const ues = genUES(curriculumVersions, semesters, departments);
  const ecs = genECs(ues);
  const academicRules = genAcademicRules(schools, academicYears);

  return {
    schools,
    faculties,
    departments,
    lmdLevels,
    programs,
    academicYears,
    semesters,
    curriculumVersions,
    ues,
    ecs,
    academicRules,
  };
}

/**
 * Génère les inserts SQL pour les fixtures (utile pour seeding manuel).
 */
export function generateFixtureSQL(fixtures = generateLMDFixtures()): string {
  const lines: string[] = [];
  lines.push("-- LMD Fixtures for CI testing");
  lines.push("-- Generated from tests/fixtures/lmd-fixtures.ts");
  lines.push("-- Seed: " + LMD_SEED);
  lines.push("");

  const tables = [
    { name: "schools", data: fixtures.schools },
    { name: "faculties", data: fixtures.faculties },
    { name: "departments", data: fixtures.departments },
    { name: "lmd_levels", data: fixtures.lmdLevels },
    { name: "programs", data: fixtures.programs },
    { name: "academic_years", data: fixtures.academicYears },
    { name: "semesters", data: fixtures.semesters },
    { name: "curriculum_versions", data: fixtures.curriculumVersions },
    { name: "ues", data: fixtures.ues },
    { name: "ecs", data: fixtures.ecs },
    { name: "academic_rules", data: fixtures.academicRules },
  ];

  for (const table of tables) {
    if (table.data.length === 0) continue;
    lines.push(`-- ${table.name}`);
    for (const row of table.data) {
      const cols = Object.keys(row);
      const vals = cols.map(c => {
        const v = row[c as keyof typeof row];
        if (v === null) return "NULL";
        if (typeof v === "string") return `'${v.replace(/'/g, "''")}'`;
        if (typeof v === "boolean") return v ? "true" : "false";
        return String(v);
      });
      lines.push(`INSERT INTO public.${table.name} (${cols.join(", ")}) VALUES (${vals.join(", ")}) ON CONFLICT DO NOTHING;`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

// Export pour les tests
export { LMD_SEED, deterministicUUID };