"use client";

import { useEffect, useState } from "react";
import styles from "./ParentSpace.module.css";

type Student = { id: string; nom: string; prenom: string | null; matricule: string | null; allowed_scopes: string[] };
type Attendance = { id: string; student_id: string; scanned_at: string; statut: string; source: string };
type Result = { id: string; student_id: string; average: number | null; credits_earned: number | null; decision: string | null; published_at: string | null };
type Payment = { id: string; student_id: string; montant_gnf: number; recu_le: string; validation_status: string | null; provider_reference: string | null; payment_methods?: { name?: string; type?: string } | Array<{ name?: string; type?: string }> | null; fees?: { label?: string } | Array<{ label?: string }> | null };
type Announcement = { id: string; title: string; body: string; published_at: string | null };
type Overview = { school: { name: string; slug: string }; students: Student[] };

function one<T>(value: T | T[] | null | undefined): T | null { return Array.isArray(value) ? value[0] ?? null : value ?? null; }
function money(v: number) { return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(v) + " GNF"; }
function err(code?: string) {
  const map: Record<string, string> = { module_dormant_desactive: "Le portail parent n'est pas activé.", acces_refuse: "Aucun lien parent validé avec les autorisations nécessaires.", session_requise: "Connectez-vous pour accéder à l'espace parent.", fonctionnalite_non_deployee: "Fonctionnalité non déployée sur cet environnement." };
  return map[code ?? ""] ?? "Données indisponibles.";
}

export default function ParentSpace({ slug }: { slug: string }) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [studentId, setStudentId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [sectionError, setSectionError] = useState<Record<string, string>>({});
  const [message, setMessage] = useState({ title: "", details: "" });
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch(`/api/schools/${encodeURIComponent(slug)}/guardian/overview`, { cache: "no-store" });
        const body = await res.json() as Overview & { error?: string };
        if (!active) return;
        if (!res.ok) { setError(err(body.error)); return; }
        setOverview(body);
        setStudentId(body.students[0]?.id ?? "");
      } catch { if (active) setError("Données indisponibles."); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [slug]);

  useEffect(() => {
    if (!overview || !studentId) return;
    const student = overview.students.find((s) => s.id === studentId);
    const scopes = student?.allowed_scopes ?? [];
    const load = async <T,>(key: string, url: string, setter: (v: T[]) => void, field: string, scope: string) => {
      if (!scopes.includes(scope)) { setter([]); setSectionError((p) => ({ ...p, [key]: "Non autorisé pour cet élève." })); return; }
      const res = await fetch(url, { cache: "no-store" });
      const body = await res.json() as Record<string, unknown>;
      if (!res.ok) { setter([]); setSectionError((p) => ({ ...p, [key]: err(typeof body.error === "string" ? body.error : undefined) })); return; }
      setSectionError((p) => ({ ...p, [key]: "" }));
      setter(Array.isArray(body[field]) ? (body[field] as T[]) : []);
    };
    void load<Attendance>("attendance", `/api/schools/${encodeURIComponent(slug)}/guardian/attendance?student_id=${encodeURIComponent(studentId)}`, setAttendance, "attendance", "presence");
    void load<Result>("results", `/api/schools/${encodeURIComponent(slug)}/guardian/results?student_id=${encodeURIComponent(studentId)}`, setResults, "results", "results_published");
    void load<Payment>("payments", `/api/schools/${encodeURIComponent(slug)}/guardian/payments?student_id=${encodeURIComponent(studentId)}`, setPayments, "payments", "communications");
    void load<Announcement>("announcements", `/api/schools/${encodeURIComponent(slug)}/guardian/announcements`, setAnnouncements, "announcements", "communications");
  }, [overview, slug, studentId]);

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    setNotice("");
    const student = overview?.students.find((s) => s.id === studentId);
    if (!student?.allowed_scopes.includes("communications")) { setNotice("Communication non autorisée."); return; }
    const res = await fetch("/api/guardian/actions", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "information_request", title: message.title, details: message.details, student_id: studentId }),
    });
    const body = await res.json() as { error?: string };
    if (!res.ok) { setNotice(err(body.error)); return; }
    setMessage({ title: "", details: "" });
    setNotice("Message envoyé à l'administration.");
  }

  if (loading) return <main className={styles.wrap}><p className={styles.notice}>Chargement…</p></main>;
  if (error || !overview) return <main className={styles.wrap}><p className={styles.error}>{error ?? "Données indisponibles."}</p></main>;
  const student = overview.students.find((s) => s.id === studentId);

  return (
    <main className={styles.wrap}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Espace parents</p>
        <h1>{overview.school.name}</h1>
        <p className={styles.subtitle}>Consultez les notes, absences, paiements et annonces pour vos enfants autorisés.</p>
      </header>
      <label className={styles.field}>Élève
        <select value={studentId} onChange={(e) => setStudentId(e.target.value)}>
          {overview.students.map((s) => <option key={s.id} value={s.id}>{[s.prenom, s.nom].filter(Boolean).join(" ") || s.matricule || s.id}</option>)}
        </select>
      </label>

      <section className={styles.card}><h2>Absences / présences</h2>
        {sectionError.attendance ? <p className={styles.notice}>{sectionError.attendance}</p> : attendance.length === 0 ? <p className={styles.notice}>Aucune présence enregistrée.</p> : (
          <div className={styles.tableWrap}><table className={styles.table}><thead><tr><th>Date</th><th>Statut</th><th>Source</th></tr></thead><tbody>
            {attendance.slice(0, 30).map((row) => <tr key={row.id}><td>{new Date(row.scanned_at).toLocaleString("fr-FR")}</td><td>{row.statut}</td><td>{row.source}</td></tr>)}
          </tbody></table></div>
        )}
      </section>

      <section className={styles.card}><h2>Notes / résultats publiés</h2>
        {sectionError.results ? <p className={styles.notice}>{sectionError.results}</p> : results.length === 0 ? <p className={styles.notice}>Aucun résultat publié.</p> : (
          <div className={styles.tableWrap}><table className={styles.table}><thead><tr><th>Moyenne</th><th>Crédits</th><th>Décision</th><th>Publié le</th></tr></thead><tbody>
            {results.map((row) => <tr key={row.id}><td>{row.average === null ? "—" : Number(row.average).toFixed(2)}</td><td>{row.credits_earned ?? 0}</td><td>{row.decision ?? "—"}</td><td>{row.published_at ? new Date(row.published_at).toLocaleDateString("fr-FR") : "—"}</td></tr>)}
          </tbody></table></div>
        )}
      </section>

      <section className={styles.card}><h2>Paiements</h2>
        {sectionError.payments ? <p className={styles.notice}>{sectionError.payments}</p> : payments.length === 0 ? <p className={styles.notice}>Aucun paiement trouvé.</p> : (
          <div className={styles.tableWrap}><table className={styles.table}><thead><tr><th>Date</th><th>Montant</th><th>Statut</th><th>Motif</th><th>Moyen</th></tr></thead><tbody>
            {payments.map((row) => { const method = one(row.payment_methods); const fee = one(row.fees); return <tr key={row.id}><td>{row.recu_le}</td><td>{money(row.montant_gnf)}</td><td>{row.validation_status ?? "—"}</td><td>{fee?.label ?? "—"}</td><td>{method?.name ?? method?.type ?? "—"}</td></tr>; })}
          </tbody></table></div>
        )}
      </section>

      <section className={styles.card}><h2>Annonces</h2>
        {sectionError.announcements ? <p className={styles.notice}>{sectionError.announcements}</p> : announcements.length === 0 ? <p className={styles.notice}>Aucune annonce.</p> : (
          <div className={styles.list}>{announcements.map((a) => <article key={a.id} className={styles.item}><strong>{a.title}</strong><p>{a.body}</p></article>)}</div>
        )}
      </section>

      <section className={styles.card}><h2>Communiquer avec l&apos;administration</h2>
        {student?.allowed_scopes.includes("communications") ? (
          <form className={styles.form} onSubmit={(e) => void sendMessage(e)}>
            <label className={styles.field}>Objet<input value={message.title} onChange={(e) => setMessage((p) => ({ ...p, title: e.target.value }))} maxLength={120} required /></label>
            <label className={styles.field}>Message<textarea value={message.details} onChange={(e) => setMessage((p) => ({ ...p, details: e.target.value }))} maxLength={2000} rows={4} required /></label>
            <button className={styles.button} type="submit">Envoyer</button>
            {notice ? <p className={styles.notice}>{notice}</p> : null}
          </form>
        ) : <p className={styles.notice}>Communication non autorisée pour cet élève.</p>}
      </section>
    </main>
  );
}
