import { NextResponse, type NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import { resolvePortalContext } from "@/lib/student-portal-server";
import { buildTranscript, buildTranscriptPdf } from "@/lib/transcript";
import { createSupabaseAdmin } from "@/lib/supabase-admin";

type Context = { params: Promise<{ slug: string }> };

/**
 * GET — relevé de résultats publiés de l'étudiant (#187), lecture
 * seule : PDF versionné par défaut, `?format=json` pour la version et
 * les lignes. Résultats publiés uniquement, les siens uniquement
 * (identité par le lien compte ↔ étudiant, ID forgé refusé).
 * Document de consultation : modèle institutionnel non validé,
 * jamais présenté comme relevé officiel (OPEN-002).
 */
export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const rl = applyRateLimit(request, {
    max: 30,
    windowMs: 60_000,
    keyPrefix: "tenant:student-portal:transcript",
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }
  const resolved = await resolvePortalContext(request, slug);
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  }
  const { school, studentId } = resolved.context;

  let admin: ReturnType<typeof createSupabaseAdmin>;
  try {
    admin = createSupabaseAdmin();
  } catch {
    return NextResponse.json({ error: "releve_indisponible" }, { status: 503 });
  }
  const { data: student } = await admin
    .from("students")
    .select("nom,prenom,matricule")
    .eq("id", studentId)
    .eq("school_id", school.id)
    .maybeSingle();
  if (!student) {
    return NextResponse.json({ error: "dossier_indisponible" }, { status: 500 });
  }

  // Colonnes de version (#187) si la migration est appliquée, repli
  // propre sinon : le relevé reste publié-only dans les deux cas.
  type ResultRow = Record<string, unknown>;
  const full = await admin
    .from("student_results")
    .select(
      "id,student_id,status,average,credits_earned,decision,published_at,academic_year_id,academic_period_id,semester_id,academic_rule_id,deliberation_reference,revision"
    )
    .eq("school_id", school.id)
    .eq("student_id", studentId)
    .eq("status", "published");
  let resultRows: ResultRow[] | null = full.error
    ? null
    : ((full.data ?? []) as ResultRow[]);
  if (full.error) {
    const fallback = await admin
      .from("student_results")
      .select(
        "id,student_id,status,average,credits_earned,decision,published_at,academic_year_id,academic_period_id,semester_id"
      )
      .eq("school_id", school.id)
      .eq("student_id", studentId)
      .eq("status", "published");
    resultRows = fallback.error
      ? null
      : ((fallback.data ?? []) as ResultRow[]).map((row) => ({
          ...row,
          academic_rule_id: null,
          deliberation_reference: null,
          revision: null,
        }));
  }
  if (resultRows === null) {
    return NextResponse.json({ error: "releve_indisponible" }, { status: 500 });
  }

  const transcript = buildTranscript({
    schoolName: school.name,
    studentName: [student.prenom, student.nom].filter(Boolean).join(" "),
    matricule: (student.matricule as string | null) ?? null,
    studentId,
    generatedAt: new Date().toISOString(),
    results: resultRows.map((row) => ({
      id: row.id as string,
      student_id: row.student_id as string,
      status: row.status as string,
      average: row.average === null ? null : Number(row.average),
      credits_earned:
        row.credits_earned === null ? null : Number(row.credits_earned),
      decision: (row.decision as string | null) ?? null,
      published_at: (row.published_at as string | null) ?? null,
      period_label: row.semester_id
        ? `Semestre ${String(row.semester_id).slice(0, 8)}`
        : row.academic_period_id
          ? `Periode ${String(row.academic_period_id).slice(0, 8)}`
          : "Periode",
      academic_rule_id: (row.academic_rule_id as string | null) ?? null,
      deliberation_reference:
        (row.deliberation_reference as string | null) ?? null,
      revision: (row.revision as number | null) ?? null,
    })),
  });

  if (request.nextUrl.searchParams.get("format") === "json") {
    return NextResponse.json(
      {
        version: transcript.version,
        generated_at: transcript.generated_at,
        official: transcript.official,
        total_credits: transcript.total_credits,
        results: transcript.results,
      },
      { headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }
  return new Response(Buffer.from(buildTranscriptPdf(transcript)), {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="releve-${transcript.version}.pdf"`,
      "cache-control": "private, no-store, max-age=0",
    },
  });
}
